import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { randomBase64Url, sha256Hex } from "./crypto";
import { LIMITS, type BoxRow, type Env } from "./types";

const SESSION_COOKIE_NAME = "box_session";

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP")?.trim();
  if (cfIp) {
    return cfIp;
  }
  return "127.0.0.1";
}

export async function verifyTurnstile(
  env: Env,
  token: string | undefined | null,
  ip: string,
): Promise<{ ok: boolean; error?: string }> {
  if (env.TURNSTILE_BYPASS === "true") {
    return { ok: true };
  }

  if (!env.TURNSTILE_SECRET_KEY) {
    return { ok: false, error: "Turnstile secret is not configured" };
  }

  if (!token || typeof token !== "string") {
    return { ok: false, error: "Please complete the human verification check" };
  }

  try {
    const form = new URLSearchParams();
    form.set("secret", env.TURNSTILE_SECRET_KEY);
    form.set("response", token);
    form.set("remoteip", ip);

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      },
    );

    if (!res.ok) {
      return { ok: false, error: "Human verification service unavailable" };
    }

    const data = (await res.json()) as { success?: boolean };
    if (!data.success) {
      return { ok: false, error: "Human verification failed. Please retry." };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: "Could not verify human check" };
  }
}

export async function consumeRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowSeconds: number,
  nowSeconds: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const expiresAt = nowSeconds + windowSeconds;
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, window_start, expires_at)
       VALUES (?1, 1, ?2, ?3)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE
           WHEN rate_limits.expires_at <= ?2 THEN 1
           ELSE rate_limits.count + 1
         END,
         window_start = CASE
           WHEN rate_limits.expires_at <= ?2 THEN ?2
           ELSE rate_limits.window_start
         END,
         expires_at = CASE
           WHEN rate_limits.expires_at <= ?2 THEN ?3
           ELSE rate_limits.expires_at
         END
       RETURNING count, expires_at`,
    )
    .bind(key, nowSeconds, expiresAt)
    .first<{ count: number; expires_at: number }>();

  const count = row?.count ?? 1;
  const retryAfterSeconds = Math.max(1, (row?.expires_at ?? expiresAt) - nowSeconds);

  return {
    allowed: count <= limit,
    retryAfterSeconds,
  };
}

export async function isAuthLockedOut(
  db: D1Database,
  key: string,
  limit: number,
  nowSeconds: number,
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const row = await db
    .prepare(
      `SELECT count, expires_at FROM rate_limits WHERE key = ?1 AND expires_at > ?2`,
    )
    .bind(key, nowSeconds)
    .first<{ count: number; expires_at: number }>();

  if (!row || row.count < limit) {
    return { locked: false, retryAfterSeconds: 0 };
  }

  return {
    locked: true,
    retryAfterSeconds: Math.max(1, row.expires_at - nowSeconds),
  };
}

export async function clearRateLimit(db: D1Database, key: string): Promise<void> {
  await db.prepare(`DELETE FROM rate_limits WHERE key = ?1`).bind(key).run();
}

export async function hasBoxAccess(
  c: Context<{ Bindings: Env }>,
  box: BoxRow,
  nowSeconds: number,
): Promise<boolean> {
  if (!box.pass_verifier) {
    return true;
  }

  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken) {
    return false;
  }

  const tokenHash = await sha256Hex(rawToken);
  const unlock = await c.env.DB.prepare(
    `SELECT 1 AS ok
     FROM session_unlocks su
     JOIN sessions s ON s.token_hash = su.token_hash
     WHERE su.token_hash = ?1
       AND su.box_id = ?2
       AND su.expires_at > ?3
       AND s.expires_at > ?3`,
  )
    .bind(tokenHash, box.id, nowSeconds)
    .first<{ ok: number }>();

  return Boolean(unlock?.ok);
}

export async function grantBoxAccess(
  c: Context<{ Bindings: Env }>,
  boxId: string,
  boxExpiresAt: number,
  remember: boolean,
  nowSeconds: number,
): Promise<void> {
  const desiredTtl = remember ? LIMITS.BOX_TTL_SECONDS : 60 * 60;
  const unlockExpiresAt = Math.min(boxExpiresAt, nowSeconds + desiredTtl);
  const sessionExpiresAt = nowSeconds + LIMITS.BOX_TTL_SECONDS;

  let rawToken = getCookie(c, SESSION_COOKIE_NAME);
  let tokenHash: string;

  if (rawToken) {
    tokenHash = await sha256Hex(rawToken);
    const existing = await c.env.DB.prepare(
      `SELECT 1 AS ok FROM sessions WHERE token_hash = ?1 AND expires_at > ?2`,
    )
      .bind(tokenHash, nowSeconds)
      .first<{ ok: number }>();
    if (!existing) {
      rawToken = undefined;
    }
  }

  if (!rawToken) {
    rawToken = randomBase64Url(32);
    tokenHash = await sha256Hex(rawToken);
    await c.env.DB.prepare(
      `INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?1, ?2, ?3)`,
    )
      .bind(tokenHash, nowSeconds, sessionExpiresAt)
      .run();
  } else {
    await c.env.DB.prepare(
      `UPDATE sessions SET expires_at = MAX(expires_at, ?1) WHERE token_hash = ?2`,
    )
      .bind(sessionExpiresAt, tokenHash!)
      .run();
  }

  await c.env.DB.prepare(
    `INSERT INTO session_unlocks (token_hash, box_id, expires_at)
     VALUES (?1, ?2, ?3)
     ON CONFLICT(token_hash, box_id) DO UPDATE SET expires_at = MAX(expires_at, ?3)`,
  )
    .bind(tokenHash!, boxId, unlockExpiresAt)
    .run();

  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "Lax",
    path: "/",
    maxAge: LIMITS.BOX_TTL_SECONDS,
  });
}

/**
 * Lightweight, low-CPU HTML tag detector for Markdown notes.
 * Strips fenced code blocks and inline code spans first so code examples
 * like `<div>` remain allowed while raw HTML elements outside code are rejected.
 */
export function containsRawHtml(markdown: string): boolean {
  // Strip fenced code blocks (``` or ~~~)
  const withoutFences = markdown.replace(
    /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g,
    "\n",
  );
  // Strip inline code spans (`...`)
  const withoutInlineCode = withoutFences.replace(/`+[^`\n]*`+/g, "");
  // Match HTML open/close/comment/declaration tags, excluding autolinks like <https://...> or <user@example.com>
  const htmlTagRegex =
    /<!--[\s\S]*?-->|<\/[a-zA-Z][a-zA-Z0-9-]*\s*>|<[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g;

  for (const match of withoutInlineCode.matchAll(htmlTagRegex)) {
    const token = match[0];
    // Allow standard Markdown autolinks such as <https://example.com> or <mailto:...>
    if (/^<(?:https?:\/\/|mailto:)[^\s<>]+>$/i.test(token)) {
      continue;
    }
    return true;
  }

  return false;
}
