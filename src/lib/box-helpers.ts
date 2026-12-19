import { useEffect, useState } from "react";
import { inferUploadKind } from "@/lib/api";

/** Whether a paste or key press came from a field the person is typing in. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]',
    ),
  );
}

function extensionFromMimeType(mimeType: string): string {
  const ext = mimeType.split("/")[1]?.split("+")[0];
  if (!ext) return "";
  return `.${ext === "jpeg" ? "jpg" : ext}`;
}

// Screenshots paste as "image.png"; give each a name that won't collide in the box.
function normalizeClipboardFile(file: File, index: number, timestamp: number) {
  const genericNames = new Set(["image.png", "pasted-image.png"]);
  if (file.name && !genericNames.has(file.name.toLowerCase())) return file;
  const prefix =
    inferUploadKind(file) === "image" ? "pasted-image" : "pasted-file";
  return new File(
    [file],
    `${prefix}-${timestamp}-${index}${extensionFromMimeType(file.type)}`,
    { type: file.type || "application/octet-stream", lastModified: timestamp },
  );
}

/** The files on a clipboard, from both `files` and `items`, without duplicates. */
export function getClipboardFiles(clipboardData: DataTransfer): File[] {
  const rawFiles = new Map<string, File>();
  const add = (file: File | null) => {
    if (file)
      rawFiles.set(
        `${file.name}-${file.size}-${file.type}-${file.lastModified}`,
        file,
      );
  };
  Array.from(clipboardData.files).forEach(add);
  Array.from(clipboardData.items).forEach((item) => {
    if (item.kind === "file") add(item.getAsFile());
  });
  const ts = Date.now();
  return Array.from(rawFiles.values()).map((file, idx) =>
    normalizeClipboardFile(file, idx, ts),
  );
}

/** The current time, updated every `intervalMs`. */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** "just now", "5 min ago", "3 h ago". */
export function timeAgo(then: number, now: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}

/** A note that is nothing but one http(s) URL shows as a link. */
export function asLink(body: string | null): string | null {
  const text = body?.trim() ?? "";
  return /^https?:\/\/\S+$/i.test(text) ? text : null;
}
