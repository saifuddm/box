export interface AppConfig {
  turnstileSiteKey: string;
  turnstileRequired: boolean;
  limits: {
    maxBoxBytes: number;
    maxItemsPerBox: number;
    maxNoteBytes: number;
    boxTtlSeconds: number;
    pairingCodeTtlSeconds: number;
  };
}

export interface BoxMeta {
  id: string;
  name: string;
  passwordProtected: boolean;
  passSalt: string | null;
  createdAt: number;
  expiresAt: number;
  bytesUsed: number;
  bytesReserved: number;
  maxBytes: number;
  itemCount: number;
  maxItems: number;
  authenticated: boolean;
}

export interface BoxItem {
  id: string;
  kind: "text" | "image" | "file";
  body: string | null;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number;
  hideContent: boolean;
  createdAt: number;
}

export interface BoxDetail {
  id: string;
  name: string;
  passwordProtected: boolean;
  createdAt: number;
  expiresAt: number;
  bytesUsed: number;
  maxBytes: number;
  itemCount: number;
  maxItems: number;
  items: BoxItem[];
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const payload = (await res.json().catch(() => null)) as
    | ({ error?: string } & T)
    | null;
  if (!res.ok) {
    throw new ApiError(
      payload?.error || `Request failed (${res.status})`,
      res.status,
    );
  }
  return payload as T;
}

let cachedConfig: Promise<AppConfig> | null = null;

export function getAppConfig(): Promise<AppConfig> {
  if (!cachedConfig) {
    cachedConfig = fetch("/api/config").then((res) =>
      parseResponse<AppConfig>(res),
    );
  }
  return cachedConfig;
}

export async function createBox(params: {
  name: string;
  passSalt?: string | null;
  authKey?: string | null;
  turnstileToken?: string | null;
}): Promise<{
  id: string;
  name: string;
  passwordProtected: boolean;
  createdAt: number;
  expiresAt: number;
}> {
  const res = await fetch("/api/boxes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return parseResponse(res);
}

export async function getBoxMeta(boxId: string): Promise<BoxMeta> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}/meta`);
  return parseResponse(res);
}

export async function getBox(boxId: string): Promise<BoxDetail> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}`);
  return parseResponse(res);
}

export async function unlockBox(params: {
  boxId: string;
  authKey: string;
  remember: boolean;
  turnstileToken?: string | null;
}): Promise<{ authenticated: boolean }> {
  const res = await fetch(
    `/api/boxes/${encodeURIComponent(params.boxId)}/unlock`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authKey: params.authKey,
        remember: params.remember,
        turnstileToken: params.turnstileToken,
      }),
    },
  );
  return parseResponse(res);
}

export async function deleteBox(boxId: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}`, {
    method: "DELETE",
  });
  return parseResponse(res);
}

export async function addTextItem(
  boxId: string,
  content: string,
): Promise<BoxItem> {
  const res = await fetch(
    `/api/boxes/${encodeURIComponent(boxId)}/items/text`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    },
  );
  const data = await parseResponse<{ item: BoxItem }>(res);
  return data.item;
}

const SAFE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

export function inferUploadKind(file: File): "image" | "file" {
  const mime = (file.type || "").toLowerCase().split(";")[0].trim();
  if (SAFE_IMAGE_MIMES.has(mime) && !/\.svgz?$/i.test(file.name)) {
    return "image";
  }
  return "file";
}

export async function uploadFileToBox(
  boxId: string,
  file: File,
): Promise<BoxItem> {
  const kind = inferUploadKind(file);
  const mimeType = file.type || "application/octet-stream";

  // 1. Reserve slot and get presigned upload URL
  const reserveRes = await fetch(
    `/api/boxes/${encodeURIComponent(boxId)}/uploads`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: file.name || "file",
        mimeType,
        sizeBytes: file.size,
        kind,
      }),
    },
  );

  const reservation = await parseResponse<{
    itemId: string;
    upload: {
      url: string;
      method: "PUT";
      headers: Record<string, string>;
    };
  }>(reserveRes);

  // 2. PUT directly to R2 (or local Wrangler R2 proxy in dev)
  try {
    const putRes = await fetch(reservation.upload.url, {
      method: reservation.upload.method,
      headers: reservation.upload.headers,
      body: file,
    });

    if (!putRes.ok) {
      throw new ApiError(
        `Direct storage upload failed (${putRes.status})`,
        putRes.status,
      );
    }
  } catch (err) {
    // Release reservation immediately on client-side upload failure
    fetch(
      `/api/boxes/${encodeURIComponent(boxId)}/uploads/${encodeURIComponent(reservation.itemId)}`,
      { method: "DELETE" },
    ).catch(() => {});
    throw err;
  }

  // 3. Commit upload (Worker verifies actual size via R2 HEAD)
  const commitRes = await fetch(
    `/api/boxes/${encodeURIComponent(boxId)}/uploads/${encodeURIComponent(reservation.itemId)}/commit`,
    { method: "POST" },
  );
  const committed = await parseResponse<{ item: BoxItem }>(commitRes);
  return committed.item;
}

export async function getItemSignedUrl(
  boxId: string,
  itemId: string,
  options?: { download?: boolean },
): Promise<{
  url: string;
  expiresAt: number;
  filename: string | null;
  mimeType: string | null;
  kind: "image" | "file";
}> {
  const qs = options?.download ? "?download=1" : "";
  const res = await fetch(
    `/api/boxes/${encodeURIComponent(boxId)}/items/${encodeURIComponent(itemId)}/url${qs}`,
  );
  return parseResponse(res);
}

export async function createPairingCode(
  boxId: string,
): Promise<{ code: string; expiresAt: number }> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}/pair`, {
    method: "POST",
  });
  return parseResponse(res);
}

export async function resolvePairingCode(params: {
  code: string;
  turnstileToken?: string | null;
}): Promise<{ boxId: string; name: string; passwordProtected: boolean }> {
  const res = await fetch("/api/pair/resolve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return parseResponse(res);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
