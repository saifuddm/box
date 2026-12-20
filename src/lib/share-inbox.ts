/**
 * What another app shared to the installed app on Android. The share sheet posts it to /share-target, where the
 * service worker (public/sw.js) saves it in this cache and opens /share, which reads it from here.
 */
const INBOX = "box-share-v1";

export interface SharedPayload {
  files: File[];
  /** The shared text and link as one note, or null when only files came. */
  note: string | null;
}

/**
 * The shared text and link as one note. A link with no other text, or text that only repeats the page title, is
 * just the link, so the box shows it as a link card.
 */
export function sharedNote(fields: {
  title?: string;
  text?: string;
  url?: string;
}): string | null {
  const title = fields.title?.trim() ?? "";
  const text = fields.text?.trim() ?? "";
  const url = fields.url?.trim() ?? "";
  if (url) {
    if (!text || text === title) return url;
    if (text.includes(url)) return text;
    return `${text}\n${url}`;
  }
  return text || null;
}

export async function readShareInbox(): Promise<SharedPayload | null> {
  if (!("caches" in window)) return null;
  const cache = await caches.open(INBOX);
  const metaRes = await cache.match("/share-inbox/meta");
  if (!metaRes) return null;
  const meta = (await metaRes.json()) as {
    title?: string;
    text?: string;
    url?: string;
    files?: number;
  };
  const files: File[] = [];
  for (let i = 0; i < (meta.files ?? 0); i++) {
    const res = await cache.match(`/share-inbox/${i}`);
    if (!res) continue;
    files.push(
      new File(
        [await res.blob()],
        decodeURIComponent(res.headers.get("X-Filename") ?? "file"),
        { type: res.headers.get("Content-Type") ?? "" },
      ),
    );
  }
  return { files, note: sharedNote(meta) };
}

export async function clearShareInbox(): Promise<void> {
  if ("caches" in window) await caches.delete(INBOX);
}
