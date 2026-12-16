import { AwsClient } from "aws4fetch";
import { hmacSha256Hex, timingSafeEqualHex } from "./crypto";
import { LIMITS, type Env } from "./types";

const SAFE_INLINE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

export function sanitizeFilename(raw: string): string {
  const stripped = raw
    .replace(/[/\\]/g, "_")
    .replace(/[\r\n\t\0"]/g, "")
    .trim();
  const safe = stripped.slice(0, 120);
  return safe || "file";
}

/**
 * Only safe raster image types may render inline.
 * SVG and HTML are explicitly excluded to prevent stored XSS.
 */
export function isSafeInlineImage(mimeType: string, filename: string): boolean {
  const normalizedMime = mimeType.toLowerCase().split(";")[0].trim();
  if (!SAFE_INLINE_IMAGE_MIMES.has(normalizedMime)) {
    return false;
  }
  if (/\.svgz?$/i.test(filename) || /\.html?$/i.test(filename)) {
    return false;
  }
  return true;
}

export function hasProductionR2SigningConfig(env: Env): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY,
  );
}

function encodeR2Key(key: string): string {
  return key
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function buildContentDisposition(
  filename: string,
  inline: boolean,
): string {
  const safeName = sanitizeFilename(filename).replace(/[^a-zA-Z0-9._ -]/g, "_");
  const encoded = encodeURIComponent(sanitizeFilename(filename));
  const type = inline ? "inline" : "attachment";
  return `${type}; filename="${safeName}"; filename*=UTF-8''${encoded}`;
}

function getLocalSigningSecret(env: Env): string {
  return env.LOCAL_STORAGE_SECRET || env.SERVER_PEPPER || "local-dev-secret";
}

export interface SignedUploadTarget {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: number;
  mode: "r2-presigned" | "local-proxy";
}

export async function createSignedUploadUrl(params: {
  env: Env;
  origin: string;
  r2Key: string;
  mimeType: string;
  sizeBytes: number;
  nowSeconds: number;
}): Promise<SignedUploadTarget> {
  const { env, origin, r2Key, mimeType, sizeBytes, nowSeconds } = params;
  const expiresAt = nowSeconds + LIMITS.UPLOAD_URL_TTL_SECONDS;
  const contentType = mimeType || "application/octet-stream";

  if (hasProductionR2SigningConfig(env)) {
    const aws = new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID!,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
      service: "s3",
      region: "auto",
    });

    const bucketName = env.R2_BUCKET_NAME || "box-objects";
    const endpoint = new URL(
      `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucketName}/${encodeR2Key(r2Key)}`,
    );
    endpoint.searchParams.set(
      "X-Amz-Expires",
      String(LIMITS.UPLOAD_URL_TTL_SECONDS),
    );

    const signed = await aws.sign(
      new Request(endpoint.toString(), {
        method: "PUT",
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(sizeBytes),
        },
      }),
      {
        aws: { signQuery: true, allHeaders: false },
      },
    );

    return {
      url: signed.url,
      method: "PUT",
      headers: {
        "Content-Type": contentType,
      },
      expiresAt,
      mode: "r2-presigned",
    };
  }

  // Local Wrangler mode: signed URL against the local Worker proxy backed by Miniflare R2.
  const payload = `PUT:${r2Key}:${expiresAt}:${contentType}:${sizeBytes}`;
  const sig = await hmacSha256Hex(getLocalSigningSecret(env), payload);
  const url = new URL(`${origin}/api/local-r2/${encodeR2Key(r2Key)}`);
  url.searchParams.set("exp", String(expiresAt));
  url.searchParams.set("ct", contentType);
  url.searchParams.set("cl", String(sizeBytes));
  url.searchParams.set("sig", sig);

  return {
    url: url.toString(),
    method: "PUT",
    headers: {
      "Content-Type": contentType,
    },
    expiresAt,
    mode: "local-proxy",
  };
}

export async function createSignedDownloadUrl(params: {
  env: Env;
  origin: string;
  r2Key: string;
  filename: string;
  mimeType: string;
  inline: boolean;
  nowSeconds: number;
}): Promise<{ url: string; expiresAt: number; mode: "r2-presigned" | "local-proxy" }> {
  const { env, origin, r2Key, filename, mimeType, inline, nowSeconds } = params;
  const expiresAt = nowSeconds + LIMITS.DOWNLOAD_URL_TTL_SECONDS;
  const safeInline = inline && isSafeInlineImage(mimeType, filename);
  const disposition = buildContentDisposition(filename, safeInline);
  const contentType = safeInline
    ? mimeType
    : "application/octet-stream";

  if (hasProductionR2SigningConfig(env)) {
    const aws = new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID!,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
      service: "s3",
      region: "auto",
    });

    const bucketName = env.R2_BUCKET_NAME || "box-objects";
    const endpoint = new URL(
      `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucketName}/${encodeR2Key(r2Key)}`,
    );
    endpoint.searchParams.set(
      "X-Amz-Expires",
      String(LIMITS.DOWNLOAD_URL_TTL_SECONDS),
    );
    endpoint.searchParams.set("response-content-disposition", disposition);
    endpoint.searchParams.set("response-content-type", contentType);

    const signed = await aws.sign(
      new Request(endpoint.toString(), { method: "GET" }),
      { aws: { signQuery: true } },
    );

    return {
      url: signed.url,
      expiresAt,
      mode: "r2-presigned",
    };
  }

  const payload = `GET:${r2Key}:${expiresAt}:${contentType}:${disposition}`;
  const sig = await hmacSha256Hex(getLocalSigningSecret(env), payload);
  const url = new URL(`${origin}/api/local-r2/${encodeR2Key(r2Key)}`);
  url.searchParams.set("exp", String(expiresAt));
  url.searchParams.set("ct", contentType);
  url.searchParams.set("cd", disposition);
  url.searchParams.set("sig", sig);

  return {
    url: url.toString(),
    expiresAt,
    mode: "local-proxy",
  };
}

export async function handleLocalR2Put(
  env: Env,
  r2Key: string,
  request: Request,
): Promise<Response> {
  if (hasProductionR2SigningConfig(env)) {
    return new Response("Not Found", { status: 404 });
  }

  const url = new URL(request.url);
  const exp = Number(url.searchParams.get("exp"));
  const ct = url.searchParams.get("ct") || "application/octet-stream";
  const cl = Number(url.searchParams.get("cl"));
  const sig = url.searchParams.get("sig") || "";
  const nowSeconds = Math.floor(Date.now() / 1000);

  if (!Number.isFinite(exp) || !Number.isFinite(cl) || exp < nowSeconds) {
    return Response.json({ error: "Upload URL expired" }, { status: 403 });
  }

  const expectedSig = await hmacSha256Hex(
    getLocalSigningSecret(env),
    `PUT:${r2Key}:${exp}:${ct}:${cl}`,
  );
  if (!timingSafeEqualHex(sig, expectedSig)) {
    return Response.json({ error: "Invalid upload signature" }, { status: 403 });
  }

  const body = await request.arrayBuffer();
  if (body.byteLength !== cl) {
    return Response.json(
      { error: "Uploaded size does not match reserved Content-Length" },
      { status: 400 },
    );
  }

  await env.BUCKET.put(r2Key, body, {
    httpMetadata: { contentType: ct },
  });

  return new Response(null, { status: 200 });
}

export async function handleLocalR2Get(
  env: Env,
  r2Key: string,
  request: Request,
): Promise<Response> {
  if (hasProductionR2SigningConfig(env)) {
    return new Response("Not Found", { status: 404 });
  }

  const url = new URL(request.url);
  const exp = Number(url.searchParams.get("exp"));
  const ct = url.searchParams.get("ct") || "application/octet-stream";
  const cd = url.searchParams.get("cd") || "attachment";
  const sig = url.searchParams.get("sig") || "";
  const nowSeconds = Math.floor(Date.now() / 1000);

  if (!Number.isFinite(exp) || exp < nowSeconds) {
    return Response.json({ error: "Download URL expired" }, { status: 403 });
  }

  const expectedSig = await hmacSha256Hex(
    getLocalSigningSecret(env),
    `GET:${r2Key}:${exp}:${ct}:${cd}`,
  );
  if (!timingSafeEqualHex(sig, expectedSig)) {
    return Response.json(
      { error: "Invalid download signature" },
      { status: 403 },
    );
  }

  const object = await env.BUCKET.get(r2Key);
  if (!object) {
    return new Response("Not Found", { status: 404 });
  }

  const headers = new Headers();
  headers.set("Content-Type", ct);
  headers.set("Content-Disposition", cd);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "private, no-store");
  headers.set("Content-Length", String(object.size));

  return new Response(object.body, { status: 200, headers });
}
