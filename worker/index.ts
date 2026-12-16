import { Hono } from "hono";
import { runCleanup } from "./cleanup";
import {
  hmacSha256Hex,
  isValidHex,
  randomBase64Url,
  randomPairingCode,
  timingSafeEqualHex,
} from "./crypto";
import {
  clearRateLimit,
  consumeRateLimit,
  containsRawHtml,
  getClientIp,
  grantBoxAccess,
  hasBoxAccess,
  isAuthLockedOut,
  verifyTurnstile,
} from "./security";
import {
  createSignedDownloadUrl,
  createSignedUploadUrl,
  handleLocalR2Get,
  handleLocalR2Put,
  isSafeInlineImage,
  sanitizeFilename,
} from "./storage";
import { LIMITS, type BoxRow, type Env, type ItemRow } from "./types";

const app = new Hono<{ Bindings: Env }>();

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function getPepper(env: Env): string {
  if (!env.SERVER_PEPPER) {
    throw new Error("SERVER_PEPPER secret is not configured");
  }
  return env.SERVER_PEPPER;
}

async function loadBox(
  db: D1Database,
  boxId: string,
  now: number,
): Promise<{ box: BoxRow } | { status: 404 | 410; error: string }> {
  const box = await db
    .prepare(`SELECT * FROM boxes WHERE id = ?1`)
    .bind(boxId)
    .first<BoxRow>();

  if (!box) {
    return { status: 404, error: "Box not found" };
  }
  if (box.expires_at <= now) {
    return { status: 410, error: "This box has expired" };
  }
  return { box };
}

function serializeItem(item: ItemRow) {
  return {
    id: item.id,
    kind: item.kind,
    body: item.body,
    filename: item.filename,
    mimeType: item.mime_type,
    sizeBytes: item.size_bytes,
    hideContent: Boolean(item.hide_content),
    createdAt: item.created_at * 1000,
  };
}

// Security headers on all API responses
app.use("/api/*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
});

app.get("/api/config", (c) => {
  const turnstileRequired = c.env.TURNSTILE_BYPASS !== "true";
  return c.json({
    turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || "",
    turnstileRequired,
    limits: {
      maxBoxBytes: LIMITS.MAX_BOX_BYTES,
      maxItemsPerBox: LIMITS.MAX_ITEMS_PER_BOX,
      maxNoteBytes: LIMITS.MAX_NOTE_BYTES,
      boxTtlSeconds: LIMITS.BOX_TTL_SECONDS,
      pairingCodeTtlSeconds: LIMITS.PAIRING_CODE_TTL_SECONDS,
    },
  });
});

app.post("/api/boxes", async (c) => {
  const now = nowSec();
  const ip = getClientIp(c.req.raw);

  const rl = await consumeRateLimit(
    c.env.DB,
    `create:${ip}`,
    LIMITS.CREATE_PER_MIN,
    60,
    now,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json(
      { error: "Too many boxes created. Please wait a minute and try again." },
      429,
    );
  }

  const body = await c.req
    .json<{
      name?: string;
      passSalt?: string | null;
      authKey?: string | null;
      turnstileToken?: string | null;
    }>()
    .catch(() => null);

  if (!body) {
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  const turnstile = await verifyTurnstile(c.env, body.turnstileToken, ip);
  if (!turnstile.ok) {
    return c.json({ error: turnstile.error }, 403);
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 1 || name.length > 80) {
    return c.json(
      { error: "Box name must be between 1 and 80 characters" },
      400,
    );
  }

  const hasSalt = body.passSalt != null && body.passSalt !== "";
  const hasKey = body.authKey != null && body.authKey !== "";
  if (hasSalt !== hasKey) {
    return c.json(
      { error: "Both passSalt and authKey are required for protected boxes" },
      400,
    );
  }

  let passSalt: string | null = null;
  let passVerifier: string | null = null;

  if (hasSalt && hasKey) {
    if (!isValidHex(body.passSalt, 16) || !isValidHex(body.authKey, 32)) {
      return c.json({ error: "Invalid password key material" }, 400);
    }
    passSalt = body.passSalt.toLowerCase();
    passVerifier = await hmacSha256Hex(
      getPepper(c.env),
      body.authKey.toLowerCase(),
    );
  }

  const id = randomBase64Url(16); // 128-bit cryptographic ID
  const expiresAt = now + LIMITS.BOX_TTL_SECONDS;

  await c.env.DB.prepare(
    `INSERT INTO boxes (id, name, pass_salt, pass_verifier, bytes_used, bytes_reserved, created_at, expires_at)
     VALUES (?1, ?2, ?3, ?4, 0, 0, ?5, ?6)`,
  )
    .bind(id, name, passSalt, passVerifier, now, expiresAt)
    .run();

  if (passVerifier) {
    await grantBoxAccess(c, id, expiresAt, true, now);
  }

  return c.json(
    {
      id,
      name,
      passwordProtected: Boolean(passVerifier),
      createdAt: now * 1000,
      expiresAt: expiresAt * 1000,
    },
    201,
  );
});

app.get("/api/boxes/:id/meta", async (c) => {
  const now = nowSec();
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  const authenticated = await hasBoxAccess(c, box, now);
  const countRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM items WHERE box_id = ?1 AND status = 'ready'`,
  )
    .bind(box.id)
    .first<{ cnt: number }>();

  return c.json({
    id: box.id,
    name: box.name,
    passwordProtected: Boolean(box.pass_verifier),
    passSalt: box.pass_salt,
    createdAt: box.created_at * 1000,
    expiresAt: box.expires_at * 1000,
    bytesUsed: box.bytes_used,
    bytesReserved: box.bytes_reserved,
    maxBytes: LIMITS.MAX_BOX_BYTES,
    itemCount: countRow?.cnt ?? 0,
    maxItems: LIMITS.MAX_ITEMS_PER_BOX,
    authenticated,
  });
});

app.get("/api/boxes/:id", async (c) => {
  const now = nowSec();
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  const authenticated = await hasBoxAccess(c, box, now);
  if (!authenticated) {
    return c.json(
      { error: "Authentication required", passwordProtected: true },
      401,
    );
  }

  const itemsResult = await c.env.DB.prepare(
    `SELECT * FROM items
     WHERE box_id = ?1 AND status = 'ready' AND hide_content = 0
     ORDER BY created_at ASC`,
  )
    .bind(box.id)
    .all<ItemRow>();

  const items = (itemsResult.results ?? []).map(serializeItem);

  return c.json({
    id: box.id,
    name: box.name,
    passwordProtected: Boolean(box.pass_verifier),
    createdAt: box.created_at * 1000,
    expiresAt: box.expires_at * 1000,
    bytesUsed: box.bytes_used,
    maxBytes: LIMITS.MAX_BOX_BYTES,
    itemCount: items.length,
    maxItems: LIMITS.MAX_ITEMS_PER_BOX,
    items,
  });
});

app.post("/api/boxes/:id/unlock", async (c) => {
  const now = nowSec();
  const ip = getClientIp(c.req.raw);
  const boxId = c.req.param("id");

  const loaded = await loadBox(c.env.DB, boxId, now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!box.pass_verifier) {
    return c.json({ authenticated: true });
  }

  const lockoutKey = `auth:${ip}:${box.id}`;
  const lockout = await isAuthLockedOut(
    c.env.DB,
    lockoutKey,
    LIMITS.AUTH_FAILURES_PER_15_MIN,
    now,
  );
  if (lockout.locked) {
    c.header("Retry-After", String(lockout.retryAfterSeconds));
    return c.json(
      {
        error: `Too many failed password attempts. Try again in ${Math.ceil(lockout.retryAfterSeconds / 60)} minute(s).`,
      },
      429,
    );
  }

  const body = await c.req
    .json<{
      authKey?: string;
      remember?: boolean;
      turnstileToken?: string | null;
    }>()
    .catch(() => null);

  if (!body) {
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  const turnstile = await verifyTurnstile(c.env, body.turnstileToken, ip);
  if (!turnstile.ok) {
    return c.json({ error: turnstile.error }, 403);
  }

  if (!isValidHex(body.authKey, 32)) {
    return c.json({ error: "Invalid password key material" }, 400);
  }

  const candidate = await hmacSha256Hex(
    getPepper(c.env),
    body.authKey.toLowerCase(),
  );

  if (!timingSafeEqualHex(candidate, box.pass_verifier)) {
    const attempt = await consumeRateLimit(
      c.env.DB,
      lockoutKey,
      LIMITS.AUTH_FAILURES_PER_15_MIN,
      15 * 60,
      now,
    );
    if (!attempt.allowed) {
      c.header("Retry-After", String(attempt.retryAfterSeconds));
      return c.json(
        { error: "Too many failed password attempts. Please wait 15 minutes." },
        429,
      );
    }
    return c.json({ error: "Incorrect password" }, 401);
  }

  await clearRateLimit(c.env.DB, lockoutKey);
  await grantBoxAccess(c, box.id, box.expires_at, body.remember !== false, now);

  return c.json({ authenticated: true });
});

app.delete("/api/boxes/:id", async (c) => {
  const now = nowSec();
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!(await hasBoxAccess(c, box, now))) {
    return c.json({ error: "Authentication required" }, 401);
  }

  const keysResult = await c.env.DB.prepare(
    `SELECT r2_key FROM items WHERE box_id = ?1 AND r2_key IS NOT NULL`,
  )
    .bind(box.id)
    .all<{ r2_key: string }>();

  const keys = (keysResult.results ?? []).map((r) => r.r2_key);

  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM boxes WHERE id = ?1`).bind(box.id),
    c.env.DB.prepare(
      `UPDATE quota
       SET active_bytes = MAX(0, active_bytes - ?1),
           reserved_bytes = MAX(0, reserved_bytes - ?2)
       WHERE id = 1`,
    ).bind(box.bytes_used, box.bytes_reserved),
  ]);

  if (keys.length > 0) {
    const deletePromise = c.env.BUCKET.delete(keys);
    try {
      c.executionCtx.waitUntil(deletePromise);
    } catch {
      await deletePromise;
    }
  }

  return c.json({ deleted: true });
});

app.post("/api/boxes/:id/items/text", async (c) => {
  const now = nowSec();
  const ip = getClientIp(c.req.raw);
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!(await hasBoxAccess(c, box, now))) {
    return c.json({ error: "Authentication required" }, 401);
  }

  const rl = await consumeRateLimit(
    c.env.DB,
    `upload:${ip}`,
    LIMITS.UPLOAD_PRESIGN_PER_MIN,
    60,
    now,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json({ error: "Too many uploads. Please slow down." }, 429);
  }

  const body = await c.req
    .json<{ content?: string }>()
    .catch(() => null);

  const text = typeof body?.content === "string" ? body.content.trim() : "";
  if (!text) {
    return c.json({ error: "Text content cannot be empty" }, 400);
  }

  const byteLength = new TextEncoder().encode(text).byteLength;
  if (byteLength > LIMITS.MAX_NOTE_BYTES) {
    return c.json(
      { error: "Text note exceeds the 64 KB maximum size" },
      413,
    );
  }

  if (containsRawHtml(text)) {
    return c.json(
      { error: "HTML elements are not allowed. Use Markdown syntax instead." },
      400,
    );
  }

  const countRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM items WHERE box_id = ?1`,
  )
    .bind(box.id)
    .first<{ cnt: number }>();

  if ((countRow?.cnt ?? 0) >= LIMITS.MAX_ITEMS_PER_BOX) {
    return c.json(
      { error: `Box has reached the ${LIMITS.MAX_ITEMS_PER_BOX} item limit` },
      400,
    );
  }

  const itemId = randomBase64Url(12);
  await c.env.DB.prepare(
    `INSERT INTO items (id, box_id, kind, body, size_bytes, status, hide_content, created_at)
     VALUES (?1, ?2, 'text', ?3, ?4, 'ready', 0, ?5)`,
  )
    .bind(itemId, box.id, text, byteLength, now)
    .run();

  return c.json(
    {
      item: {
        id: itemId,
        kind: "text" as const,
        body: text,
        filename: null,
        mimeType: null,
        sizeBytes: byteLength,
        hideContent: false,
        createdAt: now * 1000,
      },
    },
    201,
  );
});

app.post("/api/boxes/:id/uploads", async (c) => {
  const now = nowSec();
  const ip = getClientIp(c.req.raw);
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!(await hasBoxAccess(c, box, now))) {
    return c.json({ error: "Authentication required" }, 401);
  }

  const rl = await consumeRateLimit(
    c.env.DB,
    `upload:${ip}`,
    LIMITS.UPLOAD_PRESIGN_PER_MIN,
    60,
    now,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json({ error: "Too many uploads. Please slow down." }, 429);
  }

  const body = await c.req
    .json<{
      filename?: string;
      mimeType?: string;
      sizeBytes?: number;
      kind?: "image" | "file";
    }>()
    .catch(() => null);

  if (!body) {
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  const sizeBytes = Number(body.sizeBytes);
  if (
    !Number.isInteger(sizeBytes) ||
    sizeBytes <= 0 ||
    sizeBytes > LIMITS.MAX_BOX_BYTES
  ) {
    return c.json(
      { error: "File size must be between 1 byte and 50 MB" },
      413,
    );
  }

  const filename = sanitizeFilename(body.filename || "file");
  const mimeType =
    typeof body.mimeType === "string" && body.mimeType.trim()
      ? body.mimeType.trim().slice(0, 128)
      : "application/octet-stream";

  // SVG and non-raster image types are forced to "file" so they download as attachments.
  const kind: "image" | "file" =
    body.kind === "image" && isSafeInlineImage(mimeType, filename)
      ? "image"
      : "file";

  const countRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM items WHERE box_id = ?1`,
  )
    .bind(box.id)
    .first<{ cnt: number }>();

  if ((countRow?.cnt ?? 0) >= LIMITS.MAX_ITEMS_PER_BOX) {
    return c.json(
      { error: `Box has reached the ${LIMITS.MAX_ITEMS_PER_BOX} item limit` },
      400,
    );
  }

  // 1. Atomically reserve global 5 GB ceiling
  const globalRes = await c.env.DB.prepare(
    `UPDATE quota
     SET reserved_bytes = reserved_bytes + ?1
     WHERE id = 1 AND active_bytes + reserved_bytes + ?1 <= ?2`,
  )
    .bind(sizeBytes, LIMITS.GLOBAL_MAX_BYTES)
    .run();

  if ((globalRes.meta?.changes ?? 0) === 0) {
    return c.json(
      {
        error:
          "Storage capacity ceiling reached. New uploads are temporarily paused.",
      },
      503,
    );
  }

  // 2. Atomically reserve per-box 50 MB limit
  const boxRes = await c.env.DB.prepare(
    `UPDATE boxes
     SET bytes_reserved = bytes_reserved + ?1
     WHERE id = ?2
       AND expires_at > ?3
       AND bytes_used + bytes_reserved + ?1 <= ?4`,
  )
    .bind(sizeBytes, box.id, now, LIMITS.MAX_BOX_BYTES)
    .run();

  if ((boxRes.meta?.changes ?? 0) === 0) {
    await c.env.DB.prepare(
      `UPDATE quota SET reserved_bytes = MAX(0, reserved_bytes - ?1) WHERE id = 1`,
    )
      .bind(sizeBytes)
      .run();
    return c.json(
      { error: "This upload exceeds the 50 MB per-box storage limit" },
      413,
    );
  }

  const itemId = randomBase64Url(12);
  const r2Key = `${box.id}/${itemId}/${filename}`;

  await c.env.DB.prepare(
    `INSERT INTO items (id, box_id, kind, r2_key, filename, mime_type, size_bytes, status, hide_content, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', 0, ?8)`,
  )
    .bind(itemId, box.id, kind, r2Key, filename, mimeType, sizeBytes, now)
    .run();

  const origin = new URL(c.req.url).origin;
  const upload = await createSignedUploadUrl({
    env: c.env,
    origin,
    r2Key,
    mimeType,
    sizeBytes,
    nowSeconds: now,
  });

  return c.json(
    {
      itemId,
      kind,
      filename,
      mimeType,
      sizeBytes,
      upload,
    },
    201,
  );
});

app.post("/api/boxes/:id/uploads/:itemId/commit", async (c) => {
  const now = nowSec();
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!(await hasBoxAccess(c, box, now))) {
    return c.json({ error: "Authentication required" }, 401);
  }

  const itemId = c.req.param("itemId");
  const item = await c.env.DB.prepare(
    `SELECT * FROM items WHERE id = ?1 AND box_id = ?2`,
  )
    .bind(itemId, box.id)
    .first<ItemRow>();

  if (!item || !item.r2_key) {
    return c.json({ error: "Upload reservation not found" }, 404);
  }

  if (item.status === "ready") {
    return c.json({ item: serializeItem(item) });
  }

  const head = await c.env.BUCKET.head(item.r2_key);
  if (!head || head.size <= 0 || head.size > item.size_bytes) {
    if (head) {
      await c.env.BUCKET.delete(item.r2_key);
    }
    await c.env.DB.batch([
      c.env.DB.prepare(
        `DELETE FROM items WHERE id = ?1 AND status = 'pending'`,
      ).bind(item.id),
      c.env.DB.prepare(
        `UPDATE boxes SET bytes_reserved = MAX(0, bytes_reserved - ?1) WHERE id = ?2`,
      ).bind(item.size_bytes, box.id),
      c.env.DB.prepare(
        `UPDATE quota SET reserved_bytes = MAX(0, reserved_bytes - ?1) WHERE id = 1`,
      ).bind(item.size_bytes),
    ]);

    return c.json(
      { error: "Uploaded file was missing or exceeded reserved size" },
      400,
    );
  }

  const actualSize = head.size;
  const reservedSize = item.size_bytes;

  const commitRes = await c.env.DB.prepare(
    `UPDATE items SET status = 'ready', size_bytes = ?1 WHERE id = ?2 AND status = 'pending'`,
  )
    .bind(actualSize, item.id)
    .run();

  if ((commitRes.meta?.changes ?? 0) > 0) {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE boxes
         SET bytes_reserved = MAX(0, bytes_reserved - ?1),
             bytes_used = bytes_used + ?2
         WHERE id = ?3`,
      ).bind(reservedSize, actualSize, box.id),
      c.env.DB.prepare(
        `UPDATE quota
         SET reserved_bytes = MAX(0, reserved_bytes - ?1),
             active_bytes = active_bytes + ?2
         WHERE id = 1`,
      ).bind(reservedSize, actualSize),
    ]);
  }

  return c.json({
    item: serializeItem({ ...item, status: "ready", size_bytes: actualSize }),
  });
});

app.delete("/api/boxes/:id/uploads/:itemId", async (c) => {
  const now = nowSec();
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!(await hasBoxAccess(c, box, now))) {
    return c.json({ error: "Authentication required" }, 401);
  }

  const item = await c.env.DB.prepare(
    `SELECT * FROM items WHERE id = ?1 AND box_id = ?2 AND status = 'pending'`,
  )
    .bind(c.req.param("itemId"), box.id)
    .first<ItemRow>();

  if (!item) {
    return c.json({ cancelled: true });
  }

  if (item.r2_key) {
    await c.env.BUCKET.delete(item.r2_key);
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `DELETE FROM items WHERE id = ?1 AND status = 'pending'`,
    ).bind(item.id),
    c.env.DB.prepare(
      `UPDATE boxes SET bytes_reserved = MAX(0, bytes_reserved - ?1) WHERE id = ?2`,
    ).bind(item.size_bytes, box.id),
    c.env.DB.prepare(
      `UPDATE quota SET reserved_bytes = MAX(0, reserved_bytes - ?1) WHERE id = 1`,
    ).bind(item.size_bytes),
  ]);

  return c.json({ cancelled: true });
});

app.get("/api/boxes/:id/items/:itemId/url", async (c) => {
  const now = nowSec();
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!(await hasBoxAccess(c, box, now))) {
    return c.json({ error: "Authentication required" }, 401);
  }

  const item = await c.env.DB.prepare(
    `SELECT * FROM items WHERE id = ?1 AND box_id = ?2 AND status = 'ready'`,
  )
    .bind(c.req.param("itemId"), box.id)
    .first<ItemRow>();

  if (!item || !item.r2_key) {
    return c.json({ error: "Item not found" }, 404);
  }

  const forceDownload = c.req.query("download") === "1";
  const inline = !forceDownload && item.kind === "image";
  const origin = new URL(c.req.url).origin;

  const signed = await createSignedDownloadUrl({
    env: c.env,
    origin,
    r2Key: item.r2_key,
    filename: item.filename || "file",
    mimeType: item.mime_type || "application/octet-stream",
    inline,
    nowSeconds: now,
  });

  return c.json({
    url: signed.url,
    expiresAt: signed.expiresAt * 1000,
    filename: item.filename,
    mimeType: item.mime_type,
    kind: item.kind,
  });
});

app.post("/api/boxes/:id/pair", async (c) => {
  const now = nowSec();
  const ip = getClientIp(c.req.raw);
  const loaded = await loadBox(c.env.DB, c.req.param("id"), now);
  if ("error" in loaded) {
    return c.json({ error: loaded.error }, loaded.status);
  }
  const { box } = loaded;

  if (!(await hasBoxAccess(c, box, now))) {
    return c.json({ error: "Authentication required" }, 401);
  }

  const rl = await consumeRateLimit(
    c.env.DB,
    `pair-create:${ip}`,
    LIMITS.PAIR_CREATES_PER_MIN,
    60,
    now,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json({ error: "Too many pairing code requests" }, 429);
  }

  const existing = await c.env.DB.prepare(
    `SELECT code, expires_at FROM pairing_codes
     WHERE box_id = ?1 AND expires_at > ?2
     ORDER BY expires_at DESC LIMIT 1`,
  )
    .bind(box.id, now + 60)
    .first<{ code: string; expires_at: number }>();

  if (existing) {
    return c.json({
      code: existing.code,
      expiresAt: existing.expires_at * 1000,
    });
  }

  const expiresAt = Math.min(box.expires_at, now + LIMITS.PAIRING_CODE_TTL_SECONDS);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomPairingCode(6);
    try {
      await c.env.DB.prepare(
        `INSERT INTO pairing_codes (code, box_id, expires_at) VALUES (?1, ?2, ?3)`,
      )
        .bind(code, box.id, expiresAt)
        .run();
      return c.json({ code, expiresAt: expiresAt * 1000 }, 201);
    } catch {
      // Retry on rare primary-key collision
    }
  }

  return c.json({ error: "Could not generate pairing code" }, 500);
});

app.post("/api/pair/resolve", async (c) => {
  const now = nowSec();
  const ip = getClientIp(c.req.raw);

  const rl = await consumeRateLimit(
    c.env.DB,
    `pair:${ip}`,
    LIMITS.PAIR_LOOKUPS_PER_15_MIN,
    15 * 60,
    now,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json(
      { error: "Too many pairing code attempts. Try again in 15 minutes." },
      429,
    );
  }

  const body = await c.req
    .json<{ code?: string; turnstileToken?: string | null }>()
    .catch(() => null);

  if (!body) {
    return c.json({ error: "Invalid JSON payload" }, 400);
  }

  const turnstile = await verifyTurnstile(c.env, body.turnstileToken, ip);
  if (!turnstile.ok) {
    return c.json({ error: turnstile.error }, 403);
  }

  const normalized =
    typeof body.code === "string"
      ? body.code.toUpperCase().replace(/[^A-Z0-9]/g, "")
      : "";

  if (normalized.length !== 6) {
    return c.json({ error: "Enter a 6-character pairing code" }, 400);
  }

  const match = await c.env.DB.prepare(
    `SELECT b.id, b.name, b.pass_verifier
     FROM pairing_codes p
     JOIN boxes b ON b.id = p.box_id
     WHERE p.code = ?1 AND p.expires_at > ?2 AND b.expires_at > ?2`,
  )
    .bind(normalized, now)
    .first<{ id: string; name: string; pass_verifier: string | null }>();

  if (!match) {
    return c.json({ error: "Pairing code is invalid or has expired" }, 404);
  }

  return c.json({
    boxId: match.id,
    name: match.name,
    passwordProtected: Boolean(match.pass_verifier),
  });
});

// Local-dev-only signed R2 proxy (automatically disabled once R2_ACCOUNT_ID is set)
app.put("/api/local-r2/*", async (c) => {
  const rawPath = c.req.path.replace(/^\/api\/local-r2\//, "");
  const r2Key = rawPath
    .split("/")
    .map((part) => decodeURIComponent(part))
    .join("/");
  return handleLocalR2Put(c.env, r2Key, c.req.raw);
});

app.get("/api/local-r2/*", async (c) => {
  const rawPath = c.req.path.replace(/^\/api\/local-r2\//, "");
  const r2Key = rawPath
    .split("/")
    .map((part) => decodeURIComponent(part))
    .join("/");
  return handleLocalR2Get(c.env, r2Key, c.req.raw);
});

// Local-dev-only manual cleanup trigger for verification
app.post("/api/dev/cleanup", async (c) => {
  if (c.env.TURNSTILE_BYPASS !== "true") {
    return c.json({ error: "Not found" }, 404);
  }
  const summary = await runCleanup(c.env, nowSec());
  return c.json(summary);
});

app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

export { app };

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ) {
    ctx.waitUntil(runCleanup(env));
  },
} satisfies ExportedHandler<Env>;
