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
  /** When a device other than this one last loaded the box (ms), or null. */
  openedElsewhereAt: number | null;
}

/**
 * A link card's preview. Render title and siteName as plain text. image is an
 * https URL the browser loads directly.
 */
export interface LinkMeta {
  title: string | null;
  siteName: string | null;
  image: string | null;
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
  /**
   * null until the Worker has tried to fetch a preview for a note that is a single
   * https URL (and always null for other items). After a try it is an object,
   * with every field null when no preview was found.
   */
  linkMeta: LinkMeta | null;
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

export async function createBox(params: {
  name: string;
  passSalt?: string | null;
  authKey?: string | null;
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

const DEVICE_KEY = "box:device";

/**
 * A random ID this browser keeps, sent with box loads so the Worker can tell the device handing a box off when
 * another device opens it. Without storage, each page load gets its own.
 */
function deviceHeaders(): Record<string, string> {
  let id: string | null = null;
  try {
    id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID().replaceAll("-", "");
      localStorage.setItem(DEVICE_KEY, id);
    }
  } catch {
    id ??= crypto.randomUUID().replaceAll("-", "");
  }
  return { "X-Box-Device": id };
}

export async function getBoxMeta(boxId: string): Promise<BoxMeta> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}/meta`, {
    headers: deviceHeaders(),
  });
  return parseResponse(res);
}

export async function getBox(boxId: string): Promise<BoxDetail> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}`, {
    headers: deviceHeaders(),
  });
  return parseResponse(res);
}

export async function unlockBox(params: {
  boxId: string;
  authKey: string;
  remember: boolean;
}): Promise<{ authenticated: boolean }> {
  const res = await fetch(
    `/api/boxes/${encodeURIComponent(params.boxId)}/unlock`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authKey: params.authKey,
        remember: params.remember,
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

/** Replaces a text item's whole body. The last write wins. */
export async function updateTextItem(
  boxId: string,
  itemId: string,
  content: string,
): Promise<BoxItem> {
  const res = await fetch(
    `/api/boxes/${encodeURIComponent(boxId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    },
  );
  const data = await parseResponse<{ item: BoxItem }>(res);
  return data.item;
}

/** Deletes one ready item (note, link, image, or file) and frees its storage. */
export async function deleteItem(
  boxId: string,
  itemId: string,
): Promise<{ deleted: boolean }> {
  const res = await fetch(
    `/api/boxes/${encodeURIComponent(boxId)}/items/${encodeURIComponent(itemId)}`,
    { method: "DELETE" },
  );
  return parseResponse(res);
}

/**
 * Saves a new order. itemIds lists every item getBox returned, in the same
 * direction: first is the oldest end, last is the newest end. Throws ApiError
 * with status 409 when the box's items changed; reload and retry.
 */
export async function reorderItems(
  boxId: string,
  itemIds: string[],
): Promise<{ itemIds: string[] }> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}/order`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemIds }),
  });
  return parseResponse(res);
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

/**
 * Returns the box's unexpired pairing code, or a new one. With force, always makes
 * a new code and expires the old one.
 */
export async function createPairingCode(
  boxId: string,
  options?: { force?: boolean },
): Promise<{ code: string; expiresAt: number }> {
  const res = await fetch(`/api/boxes/${encodeURIComponent(boxId)}/pair`, {
    method: "POST",
    ...(options?.force
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force: true }),
        }
      : {}),
  });
  return parseResponse(res);
}

export async function resolvePairingCode(params: {
  code: string;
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
