import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deriveAuthKey, generateSaltHex } from "../src/lib/crypto";
import { app } from "../worker/index";
import {
  fetchLinkMeta,
  isAllowedUrl,
  isPublicAddress,
  parseLinkMeta,
} from "../worker/link-preview";
import {
  hmacSha256Hex,
  isValidHex,
  randomBase64Url,
  randomPairingCode,
  timingSafeEqualHex,
} from "../worker/crypto";
import { containsRawHtml } from "../worker/security";
import {
  createSignedDownloadUrl,
  createSignedUploadUrl,
  isSafeInlineImage,
  sanitizeFilename,
} from "../worker/storage";
import type { Env } from "../worker/types";

const prodEnvStub = {
  SERVER_PEPPER: "test-pepper-secret",
  R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  R2_ACCESS_KEY_ID: "AKIAEXAMPLEACCESSKEY",
  R2_SECRET_ACCESS_KEY: "example-secret-access-key-for-s3v4-signing",
  R2_BUCKET_NAME: "box-objects",
} as unknown as Env;

describe("client PBKDF2 + server peppered HMAC auth", () => {
  it("derives a 32-byte key in the browser and verifies against server pepper", async () => {
    const salt = generateSaltHex();
    expect(isValidHex(salt, 16)).toBe(true);

    const authKey = await deriveAuthKey("correct-horse-battery", salt);
    expect(isValidHex(authKey, 32)).toBe(true);

    const verifier = await hmacSha256Hex("server-pepper-1", authKey);
    const sameAttempt = await hmacSha256Hex("server-pepper-1", authKey);
    const wrongPepper = await hmacSha256Hex("server-pepper-2", authKey);
    const wrongKey = await deriveAuthKey("wrong-password-12345", salt);
    const wrongAttempt = await hmacSha256Hex("server-pepper-1", wrongKey);

    expect(timingSafeEqualHex(verifier, sameAttempt)).toBe(true);
    expect(timingSafeEqualHex(verifier, wrongPepper)).toBe(false);
    expect(timingSafeEqualHex(verifier, wrongAttempt)).toBe(false);
  });

  it("generates 128-bit URL-safe box IDs and unambiguous 6-char pairing codes", () => {
    const id = randomBase64Url(16);
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);

    for (let i = 0; i < 50; i++) {
      const code = randomPairingCode(6);
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    }
  });
});

describe("Markdown raw HTML filter", () => {
  it("rejects raw HTML tags and comments", () => {
    expect(containsRawHtml("<script>alert(1)</script>")).toBe(true);
    expect(containsRawHtml("Hello <img src=x onerror=alert(1)>")).toBe(true);
    expect(containsRawHtml("<div>block</div>")).toBe(true);
    expect(containsRawHtml("<!-- hidden -->")).toBe(true);
  });

  it("allows standard Markdown, autolinks, and HTML inside code spans or fences", () => {
    expect(containsRawHtml("# Title\n\n- **bold** and _italic_")).toBe(false);
    expect(containsRawHtml("Visit <https://example.com/a?b=1>")).toBe(false);
    expect(containsRawHtml("Use `<div>` in JSX")).toBe(false);
    expect(
      containsRawHtml("```html\n<script>console.log('safe')</script>\n```"),
    ).toBe(false);
  });
});

describe("R2 presigned URL signing and XSS defenses", () => {
  it("never treats SVG or HTML as safe inline images", () => {
    expect(isSafeInlineImage("image/png", "photo.png")).toBe(true);
    expect(isSafeInlineImage("image/webp", "photo.webp")).toBe(true);
    expect(isSafeInlineImage("image/svg+xml", "vector.svg")).toBe(false);
    expect(isSafeInlineImage("image/png", "spoofed.svg")).toBe(false);
    expect(isSafeInlineImage("image/png", "spoofed.html")).toBe(false);
    expect(isSafeInlineImage("text/html", "index.html")).toBe(false);
  });

  it("sanitizes path traversal and header injection in filenames", () => {
    expect(sanitizeFilename('../../evil"\r\n.txt')).toBe(".._.._evil.txt");
    expect(sanitizeFilename("   ")).toBe("file");
  });

  it("signs production S3v4 presigned PUT URLs directly to R2", async () => {
    const start = performance.now();
    const target = await createSignedUploadUrl({
      env: prodEnvStub,
      origin: "https://box.example.com",
      r2Key: "box123/item456/photo.png",
      mimeType: "image/png",
      sizeBytes: 1024,
      nowSeconds: 1_765_000_000,
    });
    const elapsedMs = performance.now() - start;

    expect(target.mode).toBe("r2-presigned");
    expect(target.method).toBe("PUT");
    const parsed = new URL(target.url);
    expect(parsed.hostname).toBe(
      "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    );
    expect(parsed.pathname).toBe("/box-objects/box123/item456/photo.png");
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(elapsedMs).toBeLessThan(100);
  });

  it("forces attachment Content-Disposition on HTML and SVG downloads", async () => {
    const htmlUrl = await createSignedDownloadUrl({
      env: prodEnvStub,
      origin: "https://box.example.com",
      r2Key: "box123/item1/payload.html",
      filename: "payload.html",
      mimeType: "text/html",
      inline: true,
      nowSeconds: 1_765_000_000,
    });
    const htmlParsed = new URL(htmlUrl.url);
    expect(
      htmlParsed.searchParams.get("response-content-disposition"),
    ).toMatch(/^attachment;/);
    expect(htmlParsed.searchParams.get("response-content-type")).toBe(
      "application/octet-stream",
    );

    const pngUrl = await createSignedDownloadUrl({
      env: prodEnvStub,
      origin: "https://box.example.com",
      r2Key: "box123/item2/photo.png",
      filename: "photo.png",
      mimeType: "image/png",
      inline: true,
      nowSeconds: 1_765_000_000,
    });
    const pngParsed = new URL(pngUrl.url);
    expect(pngParsed.searchParams.get("response-content-disposition")).toMatch(
      /^inline;/,
    );
    expect(pngParsed.searchParams.get("response-content-type")).toBe(
      "image/png",
    );
  });
});

// ---------------------------------------------------------------------------
// Route contracts. The Worker app runs against an in-memory SQLite database with
// every migration applied, behind a small D1 adapter, and a recording R2 stub.
// ---------------------------------------------------------------------------

type SqlValue = string | number | null;

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../migrations");
const MIGRATION_FILES = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();

function applyMigrations(sqlite: DatabaseSync, files: string[]) {
  for (const file of files) {
    sqlite.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
  }
}

type Interleave = { sql: string; run: () => Promise<unknown> };

/**
 * Enough of D1 for the Worker: numbered ?N params, first/all/run, and a
 * transactional batch. `interleaves` runs another request just before the first
 * statement or batch whose SQL contains a fragment, to reproduce races.
 */
function createD1(sqlite: DatabaseSync, interleaves: Interleave[] = []): Env["DB"] {
  const interleave = async (sqls: string[]) => {
    const index = interleaves.findIndex((h) => sqls.some((sql) => sql.includes(h.sql)));
    if (index !== -1) {
      const [hook] = interleaves.splice(index, 1);
      await hook.run();
    }
  };
  const statement = (sql: string, params: SqlValue[] = []) => {
    const runNow = () => ({
      results: [],
      success: true,
      meta: { changes: Number(sqlite.prepare(sql).run(...params).changes) },
    });
    return {
      sql,
      bind: (...next: SqlValue[]) => statement(sql, next),
      first: async () => {
        await interleave([sql]);
        return sqlite.prepare(sql).get(...params) ?? null;
      },
      all: async () => {
        await interleave([sql]);
        return { results: sqlite.prepare(sql).all(...params), success: true, meta: {} };
      },
      run: async () => {
        await interleave([sql]);
        return runNow();
      },
      runNow,
    };
  };
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: ReturnType<typeof statement>[]) => {
      await interleave(statements.map((s) => s.sql));
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((s) => s.runNow());
        sqlite.exec("COMMIT");
        return results;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  } as unknown as Env["DB"];
}

function setupWorker() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  applyMigrations(sqlite, MIGRATION_FILES);

  const interleaves: Interleave[] = [];
  /** Runs `run` once, just before the Worker's next SQL containing `sql`. */
  const before = (sql: string, run: () => Promise<unknown>) => {
    interleaves.push({ sql, run });
  };

  const deletedKeys: string[] = [];
  const objectSizes = new Map<string, number>();
  const env = {
    DB: createD1(sqlite, interleaves),
    BUCKET: {
      put: async (key: string, value: Blob) => {
        objectSizes.set(key, value.size);
      },
      delete: async (keys: string | string[]) => {
        deletedKeys.push(...[keys].flat());
      },
      head: async (key: string) =>
        objectSizes.has(key) ? { size: objectSizes.get(key) } : null,
    },
    SERVER_PEPPER: "test-pepper",
  } as unknown as Env;

  const background: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => background.push(p),
    passThroughOnException: () => {},
    props: {},
  } as unknown as Parameters<typeof app.request>[3];

  async function call(
    method: string,
    route: string,
    opts: { body?: unknown; cookie?: string; device?: string; form?: FormData } = {},
  ) {
    const headers: Record<string, string> = {
      "CF-Connecting-IP": "198.51.100.7",
    };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.cookie) headers.Cookie = opts.cookie;
    if (opts.device) headers["X-Box-Device"] = opts.device;
    const res = await app.request(
      `http://box.test${route}`,
      {
        method,
        headers,
        body: opts.form ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
      },
      env,
      ctx,
    );
    // Let waitUntil work (link previews, R2 deletes) finish before asserting.
    await Promise.all(background.splice(0));
    const text = await res.text();
    return {
      status: res.status,
      body: (text.startsWith("{") ? JSON.parse(text) : {}) as Record<string, unknown>,
      text,
      cookie: res.headers.get("Set-Cookie")?.split(";")[0],
    };
  }

  async function createBox(opts: { password?: boolean } = {}) {
    const res = await call("POST", "/api/boxes", {
      body: opts.password
        ? { name: "locked", passSalt: "ab".repeat(16), authKey: "cd".repeat(32) }
        : { name: "open" },
    });
    expect(res.status).toBe(201);
    return { id: res.body.id as string, cookie: res.cookie };
  }

  async function addNote(boxId: string, content: string, cookie?: string) {
    const res = await call("POST", `/api/boxes/${boxId}/items/text`, {
      body: { content },
      cookie,
    });
    expect(res.status).toBe(201);
    return (res.body.item as { id: string }).id;
  }

  /** Inserts a committed file the way the upload commit route leaves it. */
  function addFile(boxId: string, sizeBytes: number, status = "ready") {
    const id = randomBase64Url(12);
    const r2Key = `${boxId}/${id}/file.bin`;
    sqlite
      .prepare(
        `INSERT INTO items (id, box_id, kind, r2_key, filename, mime_type, size_bytes, status, hide_content, created_at, position)
         VALUES (?1, ?2, 'file', ?3, 'file.bin', 'application/octet-stream', ?4, ?5, 0, 0,
           (SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE box_id = ?2))`,
      )
      .run(id, boxId, r2Key, sizeBytes, status);
    if (status === "ready") {
      sqlite
        .prepare(`UPDATE boxes SET bytes_used = bytes_used + ?1 WHERE id = ?2`)
        .run(sizeBytes, boxId);
      sqlite
        .prepare(`UPDATE quota SET active_bytes = active_bytes + ?1 WHERE id = 1`)
        .run(sizeBytes);
    }
    return { id, r2Key };
  }

  /** Reserves an upload and stores its object, ready for the commit route. */
  async function reserveUpload(boxId: string, sizeBytes: number) {
    const res = await call("POST", `/api/boxes/${boxId}/uploads`, {
      body: { filename: "up.bin", mimeType: "application/octet-stream", sizeBytes, kind: "file" },
    });
    expect(res.status).toBe(201);
    const itemId = res.body.itemId as string;
    objectSizes.set(`${boxId}/${itemId}/up.bin`, sizeBytes);
    return itemId;
  }

  async function listItems(boxId: string, cookie?: string) {
    const res = await call("GET", `/api/boxes/${boxId}`, { cookie });
    expect(res.status).toBe(200);
    return res.body.items as {
      id: string;
      body: string | null;
      sizeBytes: number;
      linkMeta: unknown;
    }[];
  }

  const bytesUsed = (boxId: string) =>
    (sqlite.prepare(`SELECT bytes_used FROM boxes WHERE id = ?1`).get(boxId) as {
      bytes_used: number;
    }).bytes_used;
  const quotaActive = () =>
    (sqlite.prepare(`SELECT active_bytes FROM quota WHERE id = 1`).get() as {
      active_bytes: number;
    }).active_bytes;
  const itemExists = (itemId: string) =>
    Boolean(sqlite.prepare(`SELECT 1 FROM items WHERE id = ?1`).get(itemId));

  const quotaReserved = () =>
    (sqlite.prepare(`SELECT reserved_bytes FROM quota WHERE id = 1`).get() as {
      reserved_bytes: number;
    }).reserved_bytes;
  const sql = (query: string, ...params: SqlValue[]) =>
    sqlite.prepare(query).all(...params).map((row) => ({ ...row }));

  return {
    call,
    before,
    sql,
    quotaReserved,
    createBox,
    addNote,
    addFile,
    reserveUpload,
    listItems,
    bytesUsed,
    quotaActive,
    itemExists,
    deletedKeys,
    objectSizes,
  };
}

describe("DELETE /api/boxes/:id/items/:itemId", () => {
  it("deletes a ready file, frees its bytes once, and removes its R2 object", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const big = w.addFile(box.id, 1000);
    const small = w.addFile(box.id, 300);
    const note = await w.addNote(box.id, "keep me");
    expect(w.bytesUsed(box.id)).toBe(1300);

    const res = await w.call("DELETE", `/api/boxes/${box.id}/items/${big.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: true });
    expect((await w.listItems(box.id)).map((i) => i.id)).toEqual([small.id, note]);
    expect(w.bytesUsed(box.id)).toBe(300);
    expect(w.quotaActive()).toBe(300);
    expect(w.deletedKeys).toEqual([big.r2Key]);

    // A repeat is a 404 and frees nothing more.
    const again = await w.call("DELETE", `/api/boxes/${box.id}/items/${big.id}`);
    expect(again.status).toBe(404);
    expect(w.bytesUsed(box.id)).toBe(300);

    // Notes never counted toward bytes_used, so deleting one leaves it alone.
    expect((await w.call("DELETE", `/api/boxes/${box.id}/items/${note}`)).status).toBe(200);
    expect(w.bytesUsed(box.id)).toBe(300);
    expect(w.quotaActive()).toBe(300);
    expect(w.deletedKeys).toEqual([big.r2Key]);
  });

  it("refuses pending uploads, which the upload cancel route handles", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const pending = w.addFile(box.id, 500, "pending");
    const res = await w.call("DELETE", `/api/boxes/${box.id}/items/${pending.id}`);
    expect(res.status).toBe(404);
    expect(w.itemExists(pending.id)).toBe(true);
    expect(w.deletedKeys).toEqual([]);
  });
});

describe("item routes check box access", () => {
  it("rejects another box's item and a locked box without its session", async () => {
    const w = setupWorker();
    const open = await w.createBox();
    const locked = await w.createBox({ password: true });
    const lockedNote = await w.addNote(locked.id, "secret", locked.cookie);
    await w.addNote(open.id, "mine");

    // Reaching a locked box's item through an open box's URL finds nothing.
    for (const [method, body] of [
      ["DELETE", undefined],
      ["PATCH", { content: "overwritten" }],
    ] as const) {
      const res = await w.call(method, `/api/boxes/${open.id}/items/${lockedNote}`, { body });
      expect(res.status).toBe(404);
    }

    // The locked box's own routes need its session cookie.
    const noCookie = [
      await w.call("DELETE", `/api/boxes/${locked.id}/items/${lockedNote}`),
      await w.call("PATCH", `/api/boxes/${locked.id}/items/${lockedNote}`, {
        body: { content: "overwritten" },
      }),
      await w.call("PUT", `/api/boxes/${locked.id}/order`, {
        body: { itemIds: [lockedNote] },
      }),
      await w.call("POST", `/api/boxes/${locked.id}/pair`, { body: { force: true } }),
    ];
    expect(noCookie.map((r) => r.status)).toEqual([401, 401, 401, 401]);
    expect((await w.listItems(locked.id, locked.cookie))[0].body).toBe("secret");

    const patched = await w.call("PATCH", `/api/boxes/${locked.id}/items/${lockedNote}`, {
      body: { content: "edited" },
      cookie: locked.cookie,
    });
    expect(patched.status).toBe(200);
    const deleted = await w.call("DELETE", `/api/boxes/${locked.id}/items/${lockedNote}`, {
      cookie: locked.cookie,
    });
    expect(deleted.status).toBe(200);
    expect(w.itemExists(lockedNote)).toBe(false);
  });
});

describe("PATCH /api/boxes/:id/items/:itemId", () => {
  it("replaces a note's body and byte size with the same checks as creating one", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const note = await w.addNote(box.id, "- [ ] milk\n- [ ] crème");

    const res = await w.call("PATCH", `/api/boxes/${box.id}/items/${note}`, {
      body: { content: "  - [x] milk\n- [ ] crème  " },
    });
    expect(res.status).toBe(200);
    const item = res.body.item as { id: string; body: string; sizeBytes: number };
    expect(item.id).toBe(note);
    expect(item.body).toBe("- [x] milk\n- [ ] crème");
    // 22 characters, but "è" is two UTF-8 bytes.
    expect(item.sizeBytes).toBe(23);
    expect((await w.listItems(box.id))[0]).toMatchObject({
      body: "- [x] milk\n- [ ] crème",
      sizeBytes: 23,
    });

    const rejected = [
      await w.call("PATCH", `/api/boxes/${box.id}/items/${note}`, {
        body: { content: "<img src=x onerror=alert(1)>" },
      }),
      await w.call("PATCH", `/api/boxes/${box.id}/items/${note}`, {
        body: { content: "a".repeat(64 * 1024 + 1) },
      }),
      await w.call("PATCH", `/api/boxes/${box.id}/items/${note}`, {
        body: { content: "   " },
      }),
    ];
    expect(rejected.map((r) => r.status)).toEqual([400, 413, 400]);
    expect((await w.listItems(box.id))[0].body).toBe("- [x] milk\n- [ ] crème");
  });

  it("refuses to edit files", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const file = w.addFile(box.id, 10);
    const res = await w.call("PATCH", `/api/boxes/${box.id}/items/${file.id}`, {
      body: { content: "text" },
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/boxes/:id/pair", () => {
  it("reuses the current code unless force is set, and force retires the old code", async () => {
    const w = setupWorker();
    const box = await w.createBox();

    const first = await w.call("POST", `/api/boxes/${box.id}/pair`);
    expect(first.status).toBe(201);
    const reused = await w.call("POST", `/api/boxes/${box.id}/pair`);
    expect(reused.status).toBe(200);
    expect(reused.body.code).toBe(first.body.code);
    const notForced = await w.call("POST", `/api/boxes/${box.id}/pair`, {
      body: { force: "yes" },
    });
    expect(notForced.body.code).toBe(first.body.code);

    const forced = await w.call("POST", `/api/boxes/${box.id}/pair`, {
      body: { force: true },
    });
    expect(forced.status).toBe(201);
    expect(forced.body.code).not.toBe(first.body.code);

    const oldCode = await w.call("POST", "/api/pair/resolve", {
      body: { code: first.body.code },
    });
    expect(oldCode.status).toBe(404);
    const newCode = await w.call("POST", "/api/pair/resolve", {
      body: { code: forced.body.code },
    });
    expect(newCode.status).toBe(200);
    expect(newCode.body.boxId).toBe(box.id);
  });

  it("counts forced codes against PAIR_CREATES_PER_MIN", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await w.call("POST", `/api/boxes/${box.id}/pair`, {
        body: { force: true },
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([...Array(10).fill(201), 429]);
  });
});

describe("handoff opened signal", () => {
  const sender = "sender-device-0001";
  const receiver = "receiver-device-0002";
  const openedAt = async (w: ReturnType<typeof setupWorker>, id: string, device?: string) =>
    (await w.call("GET", `/api/boxes/${id}/meta`, { device })).body.openedElsewhereAt;

  it("reports another device's load to the sender, but never the sender's own reloads", async () => {
    const w = setupWorker();
    const box = await w.createBox();

    await w.call("GET", `/api/boxes/${box.id}`, { device: sender });
    await w.call("GET", `/api/boxes/${box.id}`, { device: sender });
    expect(await openedAt(w, box.id, sender)).toBeNull();

    await w.call("GET", `/api/boxes/${box.id}`, { device: receiver });
    const seen = await openedAt(w, box.id, sender);
    expect(typeof seen).toBe("number");
    // The receiver sees the sender as the other device.
    expect(typeof (await openedAt(w, box.id, receiver))).toBe("number");

    await w.call("GET", `/api/boxes/${box.id}`, { device: sender });
    expect(await openedAt(w, box.id, sender)).toBe(seen);
    // Without a device ID there's nothing to compare against.
    expect(await openedAt(w, box.id)).toBeNull();
  });

  it("tells a locked box's visitors nothing until they unlock it", async () => {
    const w = setupWorker();
    const box = await w.createBox({ password: true });
    await w.call("GET", `/api/boxes/${box.id}`, { device: sender, cookie: box.cookie });
    expect(await openedAt(w, box.id, receiver)).toBeNull();
  });
});

describe("POST /api/share", () => {
  const share = (w: ReturnType<typeof setupWorker>, entries: [string, string | File][]) => {
    const form = new FormData();
    for (const [key, value] of entries) form.append(key, value);
    return w.call("POST", "/api/share", { form });
  };

  it("makes a box with text as notes and files as items, and answers with its handoff page", async () => {
    const w = setupWorker();
    const photo = new File([new Uint8Array(1200)], "IMG_0042.jpeg", { type: "image/jpeg" });
    const res = await share(w, [
      ["file", photo],
      ["file", new File(["Milk\nEggs"], "list.txt", { type: "text/plain" })],
      ["file", new File(["%PDF-1.7"], "ticket.pdf", { type: "application/pdf" })],
      ["text", "Platform 4"],
    ]);

    expect(res.status).toBe(201);
    const id = res.text.match(/^http:\/\/box\.test\/([\w-]{22})\?handoff=1$/)?.[1];
    expect(id).toBeDefined();
    const items = await w.listItems(id!);
    expect(items.map((i) => i.body ?? (i as { filename?: string }).filename)).toEqual([
      "Milk\nEggs",
      "Platform 4",
      "IMG_0042.jpeg",
      "ticket.pdf",
    ]);
    expect(items.map((i) => (i as { kind?: string }).kind)).toEqual(["text", "text", "image", "file"]);
    // Only files count toward storage, and every reserved byte became active.
    expect(w.bytesUsed(id!)).toBe(1200 + 8);
    expect(w.quotaActive()).toBe(1208);
    expect(w.quotaReserved()).toBe(0);
    expect(w.objectSizes.get(`${id}/${items[2].id}/IMG_0042.jpeg`)).toBe(1200);
  });

  it("adds each later item to the box the first one made, as the Shortcut's loop sends them", async () => {
    const w = setupWorker();
    const photo = (name: string, size: number) =>
      new File([new Uint8Array(size)], name, { type: "image/jpeg" });
    const first = await share(w, [["file", photo("IMG_1.jpeg", 300)], ["box", "new"]]);
    const second = await share(w, [["file", photo("IMG_2.jpeg", 500)], ["box", first.text]]);
    const third = await share(w, [["file", photo("IMG_3.jpeg", 700)], ["box", second.text]]);

    expect(second.text).toBe(first.text);
    expect(third.text).toBe(first.text);
    const id = first.text.match(/box\.test\/([\w-]{22})\?/)![1];
    expect(w.sql(`SELECT id FROM boxes`)).toEqual([{ id }]);
    const items = await w.listItems(id);
    expect(items.map((i) => (i as { filename?: string }).filename)).toEqual([
      "IMG_1.jpeg",
      "IMG_2.jpeg",
      "IMG_3.jpeg",
    ]);
    expect(w.bytesUsed(id)).toBe(1500);
    expect(w.quotaActive()).toBe(1500);
  });

  it("passes an earlier failure through instead of starting a second box", async () => {
    const w = setupWorker();
    const failed = "http://box.test/share?error=Boxjelly%20is%20full";
    const res = await share(w, [["file", new File(["x"], "a.pdf")], ["box", failed]]);
    expect(res.text).toBe(failed);
    expect(w.sql(`SELECT id FROM boxes`)).toEqual([]);
  });

  it("won't add past a box's 50 MB through the Shortcut's loop", async () => {
    const w = setupWorker();
    const mb = (n: number) => new File([new Uint8Array(n * 1024 * 1024)], `${n}.mov`);
    const first = await share(w, [["file", mb(30)]]);
    const second = await share(w, [["file", mb(30)], ["box", first.text]]);
    expect(decodeURIComponent(second.text)).toContain("over the 50 MB a box holds");
    const id = first.text.match(/box\.test\/([\w-]{22})\?/)![1];
    expect(w.bytesUsed(id)).toBe(30 * 1024 * 1024);
    expect(w.quotaReserved()).toBe(0);
    expect(w.objectSizes.size).toBe(1);
  });

  it("keeps text a note can't hold as a text file", async () => {
    const w = setupWorker();
    const res = await share(w, [["text", "<b>bold</b>"]]);
    const id = res.text.match(/box\.test\/([\w-]{22})\?/)![1];
    const items = await w.listItems(id);
    expect(items).toHaveLength(1);
    expect((items[0] as { filename?: string }).filename).toBe("shared.txt");
  });

  it("opens an explanation instead of making a box when the share doesn't fit", async () => {
    const w = setupWorker();
    const big = new File([new Uint8Array(50 * 1024 * 1024 + 1)], "clip.mov", { type: "video/quicktime" });
    const tooBig = await share(w, [["file", big]]);
    expect(tooBig.status).toBe(200);
    expect(decodeURIComponent(tooBig.text)).toMatch(/\/share\?error=This share is 50\.0 MB, over the 50 MB/);

    const empty = await share(w, [["text", "   "]]);
    expect(empty.text).toContain("/share?error=Nothing%20was%20shared");

    expect(w.sql(`SELECT id FROM boxes`)).toEqual([]);
    expect(w.quotaReserved()).toBe(0);
    expect(w.objectSizes.size).toBe(0);
  });
});

describe("PUT /api/boxes/:id/order", () => {
  it("saves the new order, and later items land at the newest end", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const a = await w.addNote(box.id, "a");
    const b = await w.addNote(box.id, "b");
    const c = await w.addNote(box.id, "c");
    expect((await w.listItems(box.id)).map((i) => i.id)).toEqual([a, b, c]);

    const res = await w.call("PUT", `/api/boxes/${box.id}/order`, {
      body: { itemIds: [c, a, b] },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ itemIds: [c, a, b] });
    expect((await w.listItems(box.id)).map((i) => i.id)).toEqual([c, a, b]);

    const d = await w.addNote(box.id, "d");
    expect((await w.listItems(box.id)).map((i) => i.id)).toEqual([c, a, b, d]);
  });

  it("rejects a list that doesn't match the box's items", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const other = await w.createBox();
    const a = await w.addNote(box.id, "a");
    const b = await w.addNote(box.id, "b");
    const foreign = await w.addNote(other.id, "x");

    const cases: [unknown, number][] = [
      [[a], 409], // missing an item
      [[a, foreign], 409], // right length, another box's item
      [[a, b, foreign], 409], // extra item
      [[a, a], 400], // duplicate
      [[a, 1], 400], // not a string
      [a, 400], // not an array
    ];
    for (const [itemIds, status] of cases) {
      const res = await w.call("PUT", `/api/boxes/${box.id}/order`, {
        body: { itemIds },
      });
      expect(res.status, JSON.stringify(itemIds)).toBe(status);
    }
    expect((await w.listItems(box.id)).map((i) => i.id)).toEqual([a, b]);
  });
});

describe("migration 0002", () => {
  it("numbers each box's existing items oldest first, breaking ties by insert order", () => {
    const sqlite = new DatabaseSync(":memory:");
    const [initial, ...rest] = MIGRATION_FILES;
    applyMigrations(sqlite, [initial]);
    sqlite.exec(`
      INSERT INTO boxes (id, name, created_at, expires_at) VALUES ('b1', 'one', 0, 9999), ('b2', 'two', 0, 9999);
      INSERT INTO items (id, box_id, kind, body, created_at) VALUES
        ('late', 'b1', 'text', 'x', 300),
        ('tie-first', 'b1', 'text', 'x', 100),
        ('tie-second', 'b1', 'text', 'x', 100),
        ('other', 'b2', 'text', 'x', 50);
    `);
    applyMigrations(sqlite, rest);
    const rows = sqlite
      .prepare(`SELECT id, position, link_meta FROM items ORDER BY id`)
      .all();
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { id: "late", position: 3, link_meta: null },
      { id: "other", position: 1, link_meta: null },
      { id: "tie-first", position: 1, link_meta: null },
      { id: "tie-second", position: 2, link_meta: null },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Link previews
// ---------------------------------------------------------------------------

type PageHandler = () => Response | Promise<Response>;

/** A fake network: DNS-over-HTTPS answers from `dns`, pages from `pages`. */
function fakeNetwork(dns: Record<string, string[]>, pages: Record<string, PageHandler>) {
  const pageRequests: string[] = [];
  const fetchFn = async (input: string | URL | Request) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.origin === "https://cloudflare-dns.com") {
      const name = url.searchParams.get("name") ?? "";
      const aaaa = url.searchParams.get("type") === "AAAA";
      const answers = (dns[name] ?? []).filter((ip) => ip.includes(":") === aaaa);
      return Response.json({
        Status: dns[name] ? 0 : 3,
        Answer: answers.map((data) => ({ type: aaaa ? 28 : 1, data })),
      });
    }
    pageRequests.push(url.href);
    const page = pages[url.href];
    return page ? page() : new Response("missing", { status: 404 });
  };
  return { fetch: fetchFn as typeof fetch, pageRequests };
}

const htmlPage = (html: string): PageHandler => () =>
  new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
const redirectTo = (location: string): PageHandler => () =>
  new Response(null, { status: 302, headers: { Location: location } });

const OG_PAGE = `<!doctype html><html><head>
  <title>Fallback title</title>
  <meta property="og:title" content="Tom &amp; Jerry&#39;s &quot;Cheese&quot;">
  <meta content="Example News" property="og:site_name">
  <meta property='og:image' content='/img/card.png'>
</head><body><meta property="og:title" content="Body tag ignored"></body></html>`;

const NO_PREVIEW = { title: null, siteName: null, image: null };

describe("link preview address checks", () => {
  it("allows only public IPv4 and global unicast IPv6 addresses", () => {
    const blocked = [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1",
      "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
      "198.18.0.1", "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254",
      "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::1",
      "2001:db8::1", "2001::1", "ff02::1", "not-an-ip",
    ];
    const allowed = ["8.8.8.8", "172.32.0.1", "100.128.0.1", "93.184.216.34", "2606:4700::6810:84e5"];
    expect(blocked.filter(isPublicAddress)).toEqual([]);
    expect(allowed.filter((ip) => !isPublicAddress(ip))).toEqual([]);
  });

  it("rejects non-https, odd ports, credentials, local names, and private IP literals in any spelling", () => {
    const blocked = [
      "http://example.com/", "https://example.com:8443/", "https://user:pw@example.com/",
      "https://localhost/", "https://printer.local/", "https://metadata.google.internal/",
      "https://intranet/", "https://127.0.0.1/", "https://2130706433/", "https://0x7f.0.0.1/",
      "https://[::1]/", "https://[::ffff:169.254.169.254]/", "https://169.254.169.254./",
    ];
    const allowed = ["https://example.com/a?b=1", "https://example.com:443/", "https://8.8.8.8/"];
    expect(blocked.filter((u) => isAllowedUrl(new URL(u)))).toEqual([]);
    expect(allowed.filter((u) => !isAllowedUrl(new URL(u)))).toEqual([]);
  });
});

describe("parseLinkMeta", () => {
  it("reads og tags from the head, decodes entities, and resolves the image against the page", () => {
    expect(parseLinkMeta(OG_PAGE, new URL("https://news.example/story"))).toEqual({
      title: `Tom & Jerry's "Cheese"`,
      siteName: "Example News",
      image: "https://news.example/img/card.png",
    });
  });

  it("falls back to <title> and drops images that aren't public https URLs", () => {
    const base = new URL("https://news.example/");
    for (const image of [
      "javascript:alert(1)", "http://news.example/a.png", "https://192.168.0.1/a.png",
      "data:image/png;base64,AAAA",
    ]) {
      const html = `<head><title> Plain\n title </title><meta property="og:image" content="${image}"></head>`;
      expect(parseLinkMeta(html, base)).toEqual({ title: "Plain title", siteName: null, image: null });
    }
  });
});

describe("fetchLinkMeta", () => {
  it("follows redirects to public pages and reads the final page's tags", async () => {
    const net = fakeNetwork(
      { "short.example": ["93.184.216.34"], "news.example": ["93.184.216.35", "2606:4700::1"] },
      {
        "https://short.example/x": redirectTo("https://news.example/start"),
        "https://news.example/start": redirectTo("/story"),
        "https://news.example/story": htmlPage(OG_PAGE),
      },
    );
    const meta = await fetchLinkMeta(new URL("https://short.example/x"), { fetch: net.fetch });
    expect(meta.title).toBe(`Tom & Jerry's "Cheese"`);
    expect(meta.image).toBe("https://news.example/img/card.png");
    expect(net.pageRequests).toEqual([
      "https://short.example/x",
      "https://news.example/start",
      "https://news.example/story",
    ]);
  });

  it("never requests a private, loopback, or metadata address, even after a redirect", async () => {
    const net = fakeNetwork(
      {
        "public.example": ["93.184.216.34"],
        "loopback.example": ["127.0.0.1"],
        "mixed.example": ["93.184.216.34", "10.0.0.8"],
        "v6.example": ["93.184.216.34", "fd00::1"],
        "rebind.example": ["192.168.1.1"],
      },
      {
        "https://public.example/to-metadata": redirectTo("https://169.254.169.254/latest/meta-data/"),
        "https://public.example/to-rebind": redirectTo("https://rebind.example/"),
        "https://public.example/to-http": redirectTo("http://public.example/"),
        "https://public.example/to-port": redirectTo("https://public.example:8080/"),
      },
    );
    const targets = [
      "https://loopback.example/",
      "https://mixed.example/",
      "https://v6.example/",
      "https://unknown.example/",
      "https://public.example/to-metadata",
      "https://public.example/to-rebind",
      "https://public.example/to-http",
      "https://public.example/to-port",
    ];
    for (const target of targets) {
      expect(await fetchLinkMeta(new URL(target), { fetch: net.fetch })).toEqual(NO_PREVIEW);
    }
    // Only the public redirectors themselves were ever requested.
    expect(net.pageRequests).toEqual(targets.filter((t) => t.includes("public.example")));
  });

  it("stops after three redirects and ignores non-HTML responses", async () => {
    const net = fakeNetwork(
      { "loop.example": ["93.184.216.34"], "api.example": ["93.184.216.34"] },
      {
        "https://loop.example/": redirectTo("https://loop.example/"),
        "https://api.example/": () => Response.json({ title: "nope" }),
      },
    );
    expect(await fetchLinkMeta(new URL("https://loop.example/"), { fetch: net.fetch })).toEqual(NO_PREVIEW);
    expect(net.pageRequests).toHaveLength(4);
    expect(await fetchLinkMeta(new URL("https://api.example/"), { fetch: net.fetch })).toEqual(NO_PREVIEW);
  });

  it("gives up at the deadline when a server stalls on headers or body", async () => {
    const net = fakeNetwork(
      { "slow.example": ["93.184.216.34"] },
      {
        "https://slow.example/headers": () => new Promise<Response>(() => {}),
        "https://slow.example/body": () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("<head><title>partial"));
              },
              pull: () => new Promise(() => {}),
            }),
            { headers: { "Content-Type": "text/html" } },
          ),
      },
    );
    for (const target of ["https://slow.example/headers", "https://slow.example/body"]) {
      const started = Date.now();
      const meta = await fetchLinkMeta(new URL(target), { fetch: net.fetch, timeoutMs: 100 });
      expect(meta).toEqual(NO_PREVIEW);
      expect(Date.now() - started).toBeLessThan(1000);
    }
  });

  it("reads at most 256 KB of an endless page", async () => {
    const chunkSize = 16 * 1024;
    let pulledBytes = 0;
    const endless: PageHandler = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            const text =
              pulledBytes === 0
                ? `<head><meta property="og:title" content="Early">`.padEnd(chunkSize)
                : " ".repeat(chunkSize);
            controller.enqueue(new TextEncoder().encode(text));
            pulledBytes += chunkSize;
          },
        }),
        { headers: { "Content-Type": "text/html" } },
      );
    const net = fakeNetwork({ "big.example": ["93.184.216.34"] }, { "https://big.example/": endless });
    const meta = await fetchLinkMeta(new URL("https://big.example/"), { fetch: net.fetch });
    expect(meta.title).toBe("Early");
    expect(pulledBytes).toBeGreaterThanOrEqual(256 * 1024);
    expect(pulledBytes).toBeLessThanOrEqual(256 * 1024 + 3 * chunkSize);
  });
});

describe("link previews on text items", () => {
  let net: ReturnType<typeof fakeNetwork>;
  beforeEach(() => {
    net = fakeNetwork(
      { "news.example": ["93.184.216.34"], "inside.example": ["10.0.0.5"] },
      { "https://news.example/story": htmlPage(OG_PAGE) },
    );
    vi.stubGlobal("fetch", net.fetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores a preview for a single https URL, and an edit to plain text clears it", async () => {
    const w = setupWorker();
    const box = await w.createBox();

    const created = await w.call("POST", `/api/boxes/${box.id}/items/text`, {
      body: { content: "https://news.example/story" },
    });
    expect((created.body.item as { linkMeta: unknown }).linkMeta).toBeNull();
    const link = (created.body.item as { id: string }).id;
    const prose = await w.addNote(box.id, "read https://news.example/story later");
    const blocked = await w.addNote(box.id, "https://inside.example/admin");

    const items = await w.listItems(box.id);
    expect(items.find((i) => i.id === link)?.linkMeta).toEqual({
      title: `Tom & Jerry's "Cheese"`,
      siteName: "Example News",
      image: "https://news.example/img/card.png",
    });
    expect(items.find((i) => i.id === prose)?.linkMeta).toBeNull();
    // Tried and found nothing, so clients can stop waiting.
    expect(items.find((i) => i.id === blocked)?.linkMeta).toEqual(NO_PREVIEW);
    expect(net.pageRequests).toEqual(["https://news.example/story"]);

    const edited = await w.call("PATCH", `/api/boxes/${box.id}/items/${link}`, {
      body: { content: "just text now" },
    });
    expect((edited.body.item as { linkMeta: unknown }).linkMeta).toBeNull();
    expect((await w.listItems(box.id)).find((i) => i.id === link)?.linkMeta).toBeNull();
  });
});

describe("concurrent requests keep counts and order consistent", () => {
  it("a delete during an upload commit can't leave bytes charged for a missing item", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const fileId = await w.reserveUpload(box.id, 1024);

    let raced: { status: number } | undefined;
    w.before("bytes_used = bytes_used +", async () => {
      raced = await w.call("DELETE", `/api/boxes/${box.id}/items/${fileId}`);
    });
    const committed = await w.call("POST", `/api/boxes/${box.id}/uploads/${fileId}/commit`);

    // The delete ran while the item was still pending, so it couldn't see it.
    expect(raced?.status).toBe(404);
    expect(committed.status).toBe(200);
    expect(w.itemExists(fileId)).toBe(true);
    expect(w.bytesUsed(box.id)).toBe(1024);
    expect(w.quotaActive()).toBe(1024);
    expect(w.quotaReserved()).toBe(0);
  });

  it("a committed upload lands at the newest end even after a reorder", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const fileId = await w.reserveUpload(box.id, 10);
    const a = await w.addNote(box.id, "a");
    const b = await w.addNote(box.id, "b");
    expect((await w.call("PUT", `/api/boxes/${box.id}/order`, { body: { itemIds: [b, a] } })).status).toBe(200);

    expect((await w.call("POST", `/api/boxes/${box.id}/uploads/${fileId}/commit`)).status).toBe(200);
    expect((await w.listItems(box.id)).map((i) => i.id)).toEqual([b, a, fileId]);
    expect(w.sql(`SELECT position FROM items WHERE box_id = ?1 ORDER BY position`, box.id)).toEqual([
      { position: 1 },
      { position: 2 },
      { position: 3 },
    ]);
  });

  it("an item delete during a box delete doesn't free its bytes twice", async () => {
    const w = setupWorker();
    const doomed = await w.createBox();
    const kept = await w.createBox();
    const small = w.addFile(doomed.id, 100);
    w.addFile(doomed.id, 400);
    w.addFile(kept.id, 500);
    expect(w.quotaActive()).toBe(1000);

    w.before("DELETE FROM boxes", () =>
      w.call("DELETE", `/api/boxes/${doomed.id}/items/${small.id}`),
    );
    expect((await w.call("DELETE", `/api/boxes/${doomed.id}`)).status).toBe(200);
    expect(w.quotaActive()).toBe(500);
  });

  it("a reorder rejects an item deleted after the request started", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const a = await w.addNote(box.id, "a");
    const b = await w.addNote(box.id, "b");
    const c = await w.addNote(box.id, "c");

    w.before("SET position", () => w.call("DELETE", `/api/boxes/${box.id}/items/${b}`));
    const res = await w.call("PUT", `/api/boxes/${box.id}/order`, { body: { itemIds: [c, b, a] } });
    expect(res.status).toBe(409);
    expect((await w.listItems(box.id)).map((i) => i.id)).toEqual([a, c]);
  });

  it("an edit of an item deleted meanwhile returns 404", async () => {
    const w = setupWorker();
    const box = await w.createBox();
    const note = await w.addNote(box.id, "note");

    w.before("UPDATE items SET body", () => w.call("DELETE", `/api/boxes/${box.id}/items/${note}`));
    const res = await w.call("PATCH", `/api/boxes/${box.id}/items/${note}`, { body: { content: "edited" } });
    expect(res.status).toBe(404);
    expect(w.itemExists(note)).toBe(false);
  });

  it("a plain pairing request racing a forced one returns the forced code", async () => {
    const w = setupWorker();
    const box = await w.createBox();

    let forced: { status: number; body: Record<string, unknown> } | undefined;
    w.before("INSERT INTO pairing_codes", async () => {
      forced = await w.call("POST", `/api/boxes/${box.id}/pair`, { body: { force: true } });
    });
    const plain = await w.call("POST", `/api/boxes/${box.id}/pair`);

    expect(forced?.status).toBe(201);
    expect(plain.body.code).toBe(forced?.body.code);
    expect(w.sql(`SELECT code FROM pairing_codes WHERE box_id = ?1`, box.id)).toEqual([
      { code: forced?.body.code },
    ]);
  });
});

describe("parseLinkMeta reads HTML the way a browser does", () => {
  const base = new URL("https://news.example/");

  it("ignores comments and script text, and allows > inside quoted values", () => {
    const html = `<head>
      <!-- <meta property="og:title" content="Old title"> </head> -->
      <script>var s = '<meta property="og:site_name" content="Fake">'; document.write("</head>");</script>
      <meta property="og:title" content="Is 5 > 4? Yes">
      <meta property=og:image content=/don't.png>
      <meta property="og:site_name" content="Live site">
    </head>`;
    expect(parseLinkMeta(html, base)).toEqual({
      title: "Is 5 > 4? Yes",
      siteName: "Live site",
      image: "https://news.example/don't.png",
    });
  });

  it("stays fast on hostile markup", () => {
    const size = 256 * 1024;
    const hostile = [
      "<meta a".repeat(size / 7),
      "<title>".repeat(size / 7),
      "<!--".repeat(size / 4),
      '<meta content="'.repeat(size / 15),
      "<meta a=b c=d e=f".repeat(size / 17),
      `<meta ${"a".repeat(size)}>`,
    ];
    const started = performance.now();
    for (const html of hostile) {
      parseLinkMeta(html, base);
    }
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("link preview images", () => {
  const pageWithImage = (image: string) =>
    htmlPage(`<head><meta property="og:title" content="Story"><meta property="og:image" content="${image}"></head>`);

  it("keeps an image only if its host resolves to public addresses in time", async () => {
    const net = fakeNetwork(
      {
        "news.example": ["93.184.216.34"],
        "cdn.example": ["93.184.216.40"],
        "intranet.example": ["10.0.0.9"],
      },
      {
        "https://news.example/public": pageWithImage("https://cdn.example/a.png"),
        "https://news.example/private": pageWithImage("https://intranet.example/a.png"),
        "https://news.example/unknown": pageWithImage("https://nowhere.example/a.png"),
      },
    );
    const run = (path: string) => fetchLinkMeta(new URL(`https://news.example${path}`), { fetch: net.fetch });

    expect(await run("/public")).toEqual({ title: "Story", siteName: null, image: "https://cdn.example/a.png" });
    expect(await run("/private")).toEqual({ title: "Story", siteName: null, image: null });
    expect(await run("/unknown")).toEqual({ title: "Story", siteName: null, image: null });
    // The image hosts were only looked up, never requested.
    expect(net.pageRequests.every((u) => u.startsWith("https://news.example/"))).toBe(true);
  });

  it("keeps the title and drops the image when the image's DNS check runs past the deadline", async () => {
    const net = fakeNetwork(
      { "news.example": ["93.184.216.34"] },
      { "https://news.example/": pageWithImage("https://slow-dns.example/a.png") },
    );
    const slowFetch = ((input: string, init?: RequestInit) =>
      String(input).includes("name=slow-dns.example")
        ? new Promise<Response>(() => {})
        : net.fetch(input, init)) as typeof fetch;
    const meta = await fetchLinkMeta(new URL("https://news.example/"), { fetch: slowFetch, timeoutMs: 100 });
    expect(meta).toEqual({ title: "Story", siteName: null, image: null });
  });
});
