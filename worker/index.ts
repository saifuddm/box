import { Hono, type Context } from "hono";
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
} from "./security";
import {
  EMPTY_LINK_META,
  fetchLinkMeta,
  previewableUrl,
  type LinkMeta,
} from "./link-preview";
import {
  createSignedDownloadUrl,
  createSignedUploadUrl,
  handleLocalR2Get,
  handleLocalR2Put,
  hasProductionR2SigningConfig,
  isSafeInlineImage,
  sanitizeFilename,
} from "./storage";
import { LIMITS, type BoxRow, type Env, type ItemRow } from "./types";
import { generateBoxName } from "../src/lib/quick-box-names";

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

function parseStoredLinkMeta(raw: string | null): LinkMeta | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<LinkMeta>;
    return {
      title: parsed.title ?? null,
      siteName: parsed.siteName ?? null,
      image: parsed.image ?? null,
    };
  } catch {
    return null;
  }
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
    linkMeta: parseStoredLinkMeta(item.link_meta),
  };
}

/** Runs work after the response is sent, or inline when there is no ExecutionContext (tests). */
async function runInBackground(
  c: Context<{ Bindings: Env }>,
  task: Promise<unknown>,
): Promise<void> {
  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}

/** The random ID a browser sends so its box loads can be told apart from other devices', or null. */
function deviceId(c: Context<{ Bindings: Env }>): string | null {
  const id = c.req.header("X-Box-Device") ?? "";
  return /^[A-Za-z0-9_-]{16,64}$/.test(id) ? id : null;
}

/** Validates a note body the same way for creating and editing. */
function validateNoteText(
  content: unknown,
):
  | { text: string; byteLength: number }
  | { error: string; status: 400 | 413 } {
  const text = typeof content === "string" ? content.trim() : "";
  if (!text) {
    return { error: "Text content cannot be empty", status: 400 };
  }

  const byteLength = new TextEncoder().encode(text).byteLength;
  if (byteLength > LIMITS.MAX_NOTE_BYTES) {
    return { error: "Text note exceeds the 64 KB maximum size", status: 413 };
  }

  if (containsRawHtml(text)) {
    return {
      error: "HTML elements are not allowed. Use Markdown syntax instead.",
      status: 400,
    };
  }

  return { text, byteLength };
}

/**
 * When a note is a single https URL, fetches its preview and stores it, or stores
 * an empty preview when the fetch fails or the caller is over the preview rate
 * limit, so clients can tell "not fetched yet" (null) from "no preview".
 */
async function storeLinkPreview(
  env: Env,
  ip: string,
  itemId: string,
  body: string,
  url: URL,
  now: number,
): Promise<void> {
  const rl = await consumeRateLimit(
    env.DB,
    `link-preview:${ip}`,
    LIMITS.LINK_PREVIEWS_PER_MIN,
    60,
    now,
  );
  const meta = rl.allowed ? await fetchLinkMeta(url) : EMPTY_LINK_META;
  // Skip the write if the note was edited while the preview was loading.
  await env.DB.prepare(
    `UPDATE items SET link_meta = ?1 WHERE id = ?2 AND body = ?3`,
  )
    .bind(JSON.stringify(meta), itemId, body)
    .run();
}

function scheduleLinkPreview(
  c: Context<{ Bindings: Env }>,
  ip: string,
  itemId: string,
  body: string,
  now: number,
): Promise<void> {
  const url = previewableUrl(body);
  if (!url) {
    return Promise.resolve();
  }
  return runInBackground(
    c,
    storeLinkPreview(c.env, ip, itemId, body, url, now).catch((err) => {
      console.error("Link preview failed", err);
    }),
  );
}

// Security headers on all API responses
app.use("/api/*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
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
    }>()
    .catch(() => null);

  if (!body) {
    return c.json({ error: "Invalid JSON payload" }, 400);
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

  // When a device other than the asking one last loaded the box, for the handoff screen's "Opened" line.
  const device = deviceId(c);
  const openedElsewhere =
    device && authenticated
      ? await c.env.DB.prepare(
          `SELECT MAX(last_seen_ms) AS at FROM box_devices WHERE box_id = ?1 AND device != ?2`,
        )
          .bind(box.id, device)
          .first<{ at: number | null }>()
      : null;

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
    openedElsewhereAt: openedElsewhere?.at ?? null,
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

  const device = deviceId(c);
  if (device) {
    await c.env.DB.prepare(
      `INSERT INTO box_devices (box_id, device, last_seen_ms) VALUES (?1, ?2, ?3)
       ON CONFLICT(box_id, device) DO UPDATE SET last_seen_ms = ?3`,
    )
      .bind(box.id, device, Date.now())
      .run();
  }

  const itemsResult = await c.env.DB.prepare(
    `SELECT * FROM items
     WHERE box_id = ?1 AND status = 'ready' AND hide_content = 0
     ORDER BY position ASC, created_at ASC`,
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
    }>()
    .catch(() => null);

  if (!body) {
    return c.json({ error: "Invalid JSON payload" }, 400);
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

  // Subtract the box's counters as they are inside this transaction, not as read
  // above, so an item delete or upload that lands in between isn't counted twice.
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE quota
       SET active_bytes = MAX(0, active_bytes - COALESCE((SELECT bytes_used FROM boxes WHERE id = ?1), 0)),
           reserved_bytes = MAX(0, reserved_bytes - COALESCE((SELECT bytes_reserved FROM boxes WHERE id = ?1), 0))
       WHERE id = 1`,
    ).bind(box.id),
    c.env.DB.prepare(`DELETE FROM boxes WHERE id = ?1`).bind(box.id),
  ]);

  if (keys.length > 0) {
    await runInBackground(c, c.env.BUCKET.delete(keys));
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

  const note = validateNoteText(body?.content);
  if ("error" in note) {
    return c.json({ error: note.error }, note.status);
  }
  const { text, byteLength } = note;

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
    `INSERT INTO items (id, box_id, kind, body, size_bytes, status, hide_content, created_at, position)
     VALUES (?1, ?2, 'text', ?3, ?4, 'ready', 0, ?5,
       (SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE box_id = ?2))`,
  )
    .bind(itemId, box.id, text, byteLength, now)
    .run();

  await scheduleLinkPreview(c, ip, itemId, text, now);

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
        linkMeta: null,
      },
    },
    201,
  );
});

app.patch("/api/boxes/:id/items/:itemId", async (c) => {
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
    `edit:${ip}`,
    LIMITS.EDITS_PER_MIN,
    60,
    now,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json({ error: "Too many edits. Please slow down." }, 429);
  }

  const body = await c.req
    .json<{ content?: string }>()
    .catch(() => null);

  const note = validateNoteText(body?.content);
  if ("error" in note) {
    return c.json({ error: note.error }, note.status);
  }
  const { text, byteLength } = note;

  const item = await c.env.DB.prepare(
    `SELECT * FROM items WHERE id = ?1 AND box_id = ?2 AND status = 'ready'`,
  )
    .bind(c.req.param("itemId"), box.id)
    .first<ItemRow>();

  if (!item) {
    return c.json({ error: "Item not found" }, 404);
  }
  if (item.kind !== "text") {
    return c.json({ error: "Only text items can be edited" }, 400);
  }
  if (item.body === text) {
    return c.json({ item: serializeItem(item) });
  }

  // Last write wins. A changed body drops its old preview and fetches a new one.
  const updated = await c.env.DB.prepare(
    `UPDATE items SET body = ?1, size_bytes = ?2, link_meta = NULL
     WHERE id = ?3 AND box_id = ?4 AND status = 'ready' AND kind = 'text'`,
  )
    .bind(text, byteLength, item.id, box.id)
    .run();
  if ((updated.meta?.changes ?? 0) === 0) {
    return c.json({ error: "Item not found" }, 404); // deleted meanwhile
  }

  await scheduleLinkPreview(c, ip, item.id, text, now);

  return c.json({
    item: serializeItem({
      ...item,
      body: text,
      size_bytes: byteLength,
      link_meta: null,
    }),
  });
});

app.delete("/api/boxes/:id/items/:itemId", async (c) => {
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

  if (!item) {
    return c.json({ error: "Item not found" }, 404);
  }

  // Only files and images count toward bytes_used. The byte updates run only while
  // the row still exists, so two concurrent deletes free the bytes once.
  const freedBytes = item.r2_key ? item.size_bytes : 0;
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE boxes SET bytes_used = MAX(0, bytes_used - ?1)
       WHERE id = ?2
         AND EXISTS (SELECT 1 FROM items WHERE id = ?3 AND status = 'ready')`,
    ).bind(freedBytes, box.id, item.id),
    c.env.DB.prepare(
      `UPDATE quota SET active_bytes = MAX(0, active_bytes - ?1)
       WHERE id = 1
         AND EXISTS (SELECT 1 FROM items WHERE id = ?2 AND status = 'ready')`,
    ).bind(freedBytes, item.id),
    c.env.DB.prepare(
      `DELETE FROM items WHERE id = ?1 AND status = 'ready'`,
    ).bind(item.id),
  ]);

  const removed = (results[2]?.meta?.changes ?? 0) > 0;
  if (removed && item.r2_key) {
    await runInBackground(c, c.env.BUCKET.delete(item.r2_key));
  }

  return c.json({ deleted: true });
});

app.put("/api/boxes/:id/order", async (c) => {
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
    `edit:${ip}`,
    LIMITS.EDITS_PER_MIN,
    60,
    now,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json({ error: "Too many edits. Please slow down." }, 429);
  }

  const body = await c.req
    .json<{ itemIds?: unknown }>()
    .catch(() => null);
  const itemIds = body?.itemIds;

  if (
    !Array.isArray(itemIds) ||
    itemIds.length > LIMITS.MAX_ITEMS_PER_BOX ||
    !itemIds.every((id): id is string => typeof id === "string") ||
    new Set(itemIds).size !== itemIds.length
  ) {
    return c.json(
      { error: "itemIds must list each of the box's item IDs once" },
      400,
    );
  }

  // One statement checks that itemIds is exactly the set GET /api/boxes/:id
  // returns and renumbers them, so an add or delete in between can't slip through.
  const visible = `box_id = ?1 AND status = 'ready' AND hide_content = 0`;
  let changed = 0;
  if (itemIds.length === 0) {
    const row = await c.env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM items WHERE ${visible}`,
    )
      .bind(box.id)
      .first<{ cnt: number }>();
    changed = row?.cnt === 0 ? 0 : -1;
  } else {
    const ids = itemIds.map((_, index) => `?${index + 3}`);
    const res = await c.env.DB.prepare(
      `UPDATE items
       SET position = CASE id ${ids.map((p, index) => `WHEN ${p} THEN ${index + 1}`).join(" ")} END
       WHERE ${visible}
         AND (SELECT COUNT(*) FROM items WHERE ${visible}) = ?2
         AND (SELECT COUNT(*) FROM items WHERE ${visible} AND id IN (${ids.join(", ")})) = ?2`,
    )
      .bind(box.id, itemIds.length, ...itemIds)
      .run();
    changed = res.meta?.changes ?? 0;
  }

  if (changed !== itemIds.length) {
    return c.json(
      { error: "The box's items have changed. Reload and try again." },
      409,
    );
  }

  return c.json({ itemIds });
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
    `INSERT INTO items (id, box_id, kind, r2_key, filename, mime_type, size_bytes, status, hide_content, created_at, position)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', 0, ?8,
       (SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE box_id = ?2))`,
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

  // One transaction. The counters move only while the item is still pending, and
  // the item turns ready last, so no other route ever sees a ready item whose
  // bytes aren't counted yet. It takes the newest position as it becomes visible.
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE boxes
       SET bytes_reserved = MAX(0, bytes_reserved - ?1),
           bytes_used = bytes_used + ?2
       WHERE id = ?3
         AND EXISTS (SELECT 1 FROM items WHERE id = ?4 AND status = 'pending')`,
    ).bind(reservedSize, actualSize, box.id, item.id),
    c.env.DB.prepare(
      `UPDATE quota
       SET reserved_bytes = MAX(0, reserved_bytes - ?1),
           active_bytes = active_bytes + ?2
       WHERE id = 1
         AND EXISTS (SELECT 1 FROM items WHERE id = ?3 AND status = 'pending')`,
    ).bind(reservedSize, actualSize, item.id),
    c.env.DB.prepare(
      `UPDATE items
       SET status = 'ready',
           size_bytes = ?1,
           position = (SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE box_id = ?3)
       WHERE id = ?2 AND status = 'pending'`,
    ).bind(actualSize, item.id, box.id),
  ]);

  if ((results[2]?.meta?.changes ?? 0) === 0) {
    // Another request committed or removed it first.
    const current = await c.env.DB.prepare(
      `SELECT * FROM items WHERE id = ?1 AND box_id = ?2 AND status = 'ready'`,
    )
      .bind(item.id, box.id)
      .first<ItemRow>();
    if (!current) {
      return c.json({ error: "Upload reservation not found" }, 404);
    }
    return c.json({ item: serializeItem(current) });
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

  // The body is optional; `{ "force": true }` replaces the current code.
  const body = await c.req
    .json<{ force?: unknown }>()
    .catch(() => null);
  const force = body?.force === true;

  // A code with more than a minute left is reused unless force is set.
  const findReusable = () =>
    c.env.DB.prepare(
      `SELECT code, expires_at FROM pairing_codes
       WHERE box_id = ?1 AND expires_at > ?2
       ORDER BY expires_at DESC LIMIT 1`,
    )
      .bind(box.id, now + 60)
      .first<{ code: string; expires_at: number }>();

  if (!force) {
    const existing = await findReusable();
    if (existing) {
      return c.json({
        code: existing.code,
        expiresAt: existing.expires_at * 1000,
      });
    }
  }

  const expiresAt = Math.min(box.expires_at, now + LIMITS.PAIRING_CODE_TTL_SECONDS);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomPairingCode(6);
    try {
      if (force) {
        // One transaction: the old codes stop working only once the new one exists.
        await c.env.DB.batch([
          c.env.DB.prepare(
            `INSERT INTO pairing_codes (code, box_id, expires_at) VALUES (?1, ?2, ?3)`,
          ).bind(code, box.id, expiresAt),
          c.env.DB.prepare(
            `DELETE FROM pairing_codes WHERE box_id = ?1 AND code != ?2`,
          ).bind(box.id, code),
        ]);
      } else {
        // Insert only if no reusable code appeared since the lookup above, such
        // as one a concurrent request made; otherwise return that one.
        const inserted = await c.env.DB.prepare(
          `INSERT INTO pairing_codes (code, box_id, expires_at)
           SELECT ?1, ?2, ?3
           WHERE NOT EXISTS (
             SELECT 1 FROM pairing_codes WHERE box_id = ?2 AND expires_at > ?4
           )`,
        )
          .bind(code, box.id, expiresAt, now + 60)
          .run();
        if ((inserted.meta?.changes ?? 0) === 0) {
          const winner = await findReusable();
          if (winner) {
            return c.json({
              code: winner.code,
              expiresAt: winner.expires_at * 1000,
            });
          }
          continue;
        }
      }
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
    .json<{ code?: string }>()
    .catch(() => null);

  if (!body) {
    return c.json({ error: "Invalid JSON payload" }, 400);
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

/**
 * The iOS Shortcut's endpoint. Each text field or small plain-text file in the form becomes a note, and every other
 * file part a photo or file. The Shortcut sends one item per request, because iOS puts only the first of several
 * items in a form field: the first request makes a box, and each later one sends the previous answer back as `box`
 * to add to that box. It answers with the page to open as plain text, which the Shortcut opens with Open URLs.
 * Failures answer the same way with a page that explains them, and a failure sent back as `box` is answered again,
 * so the Shortcut never opens raw error text and never splits one share across two boxes.
 */
app.post("/api/share", async (c) => {
  const now = nowSec();
  const ip = getClientIp(c.req.raw);
  const origin = new URL(c.req.url).origin;
  const errorPage = `${origin}/share?error=`;
  const fail = (message: string) =>
    c.text(`${errorPage}${encodeURIComponent(message)}`);

  const form = await c.req.raw.formData().catch(() => null);
  if (!form) return fail("Boxjelly couldn't read what was shared.");

  const previous = form.get("box");
  const answer = typeof previous === "string" ? previous.trim() : "";
  if (answer.startsWith(errorPage)) return c.text(answer);
  const into = answer.startsWith(`${origin}/`)
    ? (answer.slice(origin.length + 1).match(/^([A-Za-z0-9_-]{22})\?handoff=1$/)?.[1] ?? null)
    : null;

  // Adding to the box a share just made counts like any upload, so a share of many photos isn't held to the limit
  // on new boxes.
  const rl = into
    ? await consumeRateLimit(c.env.DB, `upload:${ip}`, LIMITS.UPLOAD_PRESIGN_PER_MIN, 60, now)
    : await consumeRateLimit(c.env.DB, `create:${ip}`, LIMITS.CREATE_PER_MIN, 60, now);
  if (!rl.allowed) {
    return fail(
      into
        ? "Too many items shared at once. Wait a minute and try again."
        : "Too many boxes created. Wait a minute and try again.",
    );
  }

  const notes: { text: string; byteLength: number }[] = [];
  const files: File[] = [];
  const addNote = (raw: string) => {
    const note = validateNoteText(raw);
    if (!("text" in note)) return false;
    if (!notes.some((n) => n.text === note.text)) notes.push(note);
    return true;
  };
  for (const [key, value] of form.entries()) {
    if (key === "box") continue;
    if (typeof value === "string") {
      // Text that can't be a note, such as one with HTML in it, is kept as a text file instead.
      if (value.trim() && !addNote(value)) {
        files.push(new File([value], "shared.txt", { type: "text/plain" }));
      }
      continue;
    }
    if (value.size === 0) continue;
    const isPlainText = value.type.split(";")[0].trim() === "text/plain";
    if (
      isPlainText &&
      value.size <= LIMITS.MAX_NOTE_BYTES &&
      addNote(await value.text())
    ) {
      continue;
    }
    files.push(value);
  }

  const count = notes.length + files.length;
  if (count === 0) {
    return fail(
      "Nothing was shared. Share a photo, file, link, or text to Boxjelly.",
    );
  }

  let existing = 0;
  if (into) {
    const loaded = await loadBox(c.env.DB, into, now);
    if ("error" in loaded) {
      return fail(
        loaded.status === 410
          ? "The box expired while sharing. Share again to start a new one."
          : "Boxjelly couldn't find the box it was sharing into.",
      );
    }
    if (!(await hasBoxAccess(c, loaded.box, now))) {
      return fail("That box is locked with a password.");
    }
    const countRow = await c.env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM items WHERE box_id = ?1`,
    )
      .bind(into)
      .first<{ cnt: number }>();
    existing = countRow?.cnt ?? 0;
  }
  if (existing + count > LIMITS.MAX_ITEMS_PER_BOX) {
    return fail(
      `A box holds up to ${LIMITS.MAX_ITEMS_PER_BOX} items, and this share has more than that.`,
    );
  }
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const tooBig = `This share is over the ${LIMITS.MAX_BOX_BYTES / (1024 * 1024)} MB a box holds.`;
  if (totalBytes > LIMITS.MAX_BOX_BYTES) {
    return fail(
      `This share is ${(totalBytes / (1024 * 1024)).toFixed(1)} MB, over the ${LIMITS.MAX_BOX_BYTES / (1024 * 1024)} MB a box holds.`,
    );
  }

  const reserved = await c.env.DB.prepare(
    `UPDATE quota
     SET reserved_bytes = reserved_bytes + ?1
     WHERE id = 1 AND active_bytes + reserved_bytes + ?1 <= ?2`,
  )
    .bind(totalBytes, LIMITS.GLOBAL_MAX_BYTES)
    .run();
  if ((reserved.meta?.changes ?? 0) === 0) {
    return fail("Boxjelly is full right now. Try again later.");
  }
  const releaseQuota = () =>
    c.env.DB.prepare(
      `UPDATE quota SET reserved_bytes = MAX(0, reserved_bytes - ?1) WHERE id = 1`,
    )
      .bind(totalBytes)
      .run();

  // An existing box takes the bytes now, only if they fit, so two shares into it at once can't overfill it.
  if (into) {
    const fits = await c.env.DB.prepare(
      `UPDATE boxes SET bytes_used = bytes_used + ?1
       WHERE id = ?2 AND expires_at > ?3 AND bytes_used + bytes_reserved + ?1 <= ?4`,
    )
      .bind(totalBytes, into, now, LIMITS.MAX_BOX_BYTES)
      .run();
    if ((fits.meta?.changes ?? 0) === 0) {
      await releaseQuota();
      return fail(tooBig);
    }
  }

  const id = into ?? randomBase64Url(16);
  const stored = files.map((file) => {
    const itemId = randomBase64Url(12);
    const filename = sanitizeFilename(file.name || "file");
    const mimeType =
      file.type.trim().slice(0, 128) || "application/octet-stream";
    const kind: "image" | "file" = isSafeInlineImage(mimeType, filename)
      ? "image"
      : "file";
    return { file, itemId, filename, mimeType, kind, r2Key: `${id}/${itemId}/${filename}` };
  });
  const noteIds = notes.map(() => randomBase64Url(12));
  // Each insert sees the ones before it in the batch, so items land newest last, notes before files.
  const nextPosition = `(SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE box_id = ?2)`;

  try {
    for (const s of stored) {
      await c.env.BUCKET.put(s.r2Key, s.file, {
        httpMetadata: { contentType: s.mimeType },
      });
    }
    await c.env.DB.batch([
      ...(into
        ? []
        : [
            c.env.DB.prepare(
              `INSERT INTO boxes (id, name, pass_salt, pass_verifier, bytes_used, bytes_reserved, created_at, expires_at)
               VALUES (?1, ?2, NULL, NULL, ?3, 0, ?4, ?5)`,
            ).bind(id, generateBoxName(), totalBytes, now, now + LIMITS.BOX_TTL_SECONDS),
          ]),
      ...notes.map((note, i) =>
        c.env.DB.prepare(
          `INSERT INTO items (id, box_id, kind, body, size_bytes, status, hide_content, created_at, position)
           VALUES (?1, ?2, 'text', ?3, ?4, 'ready', 0, ?5, ${nextPosition})`,
        ).bind(noteIds[i], id, note.text, note.byteLength, now),
      ),
      ...stored.map((s) =>
        c.env.DB.prepare(
          `INSERT INTO items (id, box_id, kind, r2_key, filename, mime_type, size_bytes, status, hide_content, created_at, position)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'ready', 0, ?8, ${nextPosition})`,
        ).bind(s.itemId, id, s.kind, s.r2Key, s.filename, s.mimeType, s.file.size, now),
      ),
      c.env.DB.prepare(
        `UPDATE quota
         SET reserved_bytes = MAX(0, reserved_bytes - ?1),
             active_bytes = active_bytes + ?1
         WHERE id = 1`,
      ).bind(totalBytes),
    ]);
  } catch {
    if (stored.length) {
      await c.env.BUCKET.delete(stored.map((s) => s.r2Key)).catch(() => {});
    }
    await releaseQuota();
    if (into) {
      await c.env.DB.prepare(
        `UPDATE boxes SET bytes_used = MAX(0, bytes_used - ?1) WHERE id = ?2`,
      )
        .bind(totalBytes, into)
        .run();
    }
    return fail("Boxjelly couldn't save what was shared. Try again.");
  }

  for (const [i, note] of notes.entries()) {
    await scheduleLinkPreview(c, ip, noteIds[i], note.text, now);
  }

  return c.text(`${origin}/${id}?handoff=1`, 201);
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
  if (hasProductionR2SigningConfig(c.env) || !c.env.LOCAL_STORAGE_SECRET) {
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
