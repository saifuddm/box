import { describe, expect, it } from "vitest";
import { deriveAuthKey, generateSaltHex } from "../src/lib/crypto";
import { readScan } from "../src/lib/qr-scan";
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

describe("readScan", () => {
  const origin = "https://box.example";

  it("opens box pages on this site only", () => {
    const id = "ti4C-DmZTANZ5k-tuTVZ6w";
    expect(readScan(`https://box.example/${id}`, origin)).toEqual({
      path: `/${id}`,
    });
    expect(readScan("https://box.example/demo", origin)).toEqual({
      path: "/demo",
    });
    expect(readScan(`https://evil.example/${id}`, origin)).toBeNull();
    expect(
      readScan(`https://box.example.evil.example/${id}`, origin),
    ).toBeNull();
    expect(readScan("javascript:alert(1)", origin)).toBeNull();
    // Other pages on the site aren't boxes.
    for (const page of ["/", "/about", "/open", "/ti4C-DmZTANZ5k", `/${id}/x`])
      expect(readScan(`https://box.example${page}`, origin)).toBeNull();
  });

  it("reads pairing codes with or without the dash", () => {
    expect(readScan(" k7m-9p2 ", origin)).toEqual({ code: "K7M9P2" });
    expect(readScan("K7M9P2", origin)).toEqual({ code: "K7M9P2" });
    expect(readScan("K7M-9P", origin)).toBeNull();
  });
});
