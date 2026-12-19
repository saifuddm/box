import { useEffect, useState } from "react";
import { inferUploadKind, type BoxItem } from "@/lib/api";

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

/**
 * Copies text. Call it while a tap or key press is being handled: browsers allow the clipboard only then. Where the
 * Clipboard API is missing or refuses, such as on a plain http address, it copies from a hidden field instead.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("No Clipboard API");
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const before = document.activeElement as HTMLElement | null;
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    // 16px so iOS doesn't zoom in when the field is selected.
    field.style.cssText =
      "position:fixed;top:0;left:0;opacity:0;font-size:16px";
    document.body.appendChild(field);
    field.select();
    field.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      // Treated as not copied.
    }
    field.remove();
    before?.focus({ preventScroll: true });
    return ok;
  }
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

/** A short name for an item, for button labels and announcements: a note's first line, a link's site, or a file's name. */
export function itemLabel(item: BoxItem): string {
  if (item.kind !== "text") return item.filename ?? "file";
  const link = asLink(item.body);
  if (link) {
    try {
      return new URL(link).hostname.replace(/^www\./, "");
    } catch {
      return "link";
    }
  }
  const first =
    (item.body ?? "")
      .split("\n")
      .map((l) =>
        l
          .replace(/^[\s>#]*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?/, "")
          // Links and emphasis read as their text.
          .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/[*_`~]+/g, "")
          .trim(),
      )
      .find(Boolean) ?? "";
  return first
    ? `“${first.length > 40 ? `${first.slice(0, 39)}…` : first}”`
    : "note";
}

/**
 * Ticks or unticks the Markdown task on one line of a note, counting lines from 0. Returns the note unchanged when
 * that line has no task.
 */
export function toggleTask(body: string, line: number): string {
  const lines = body.split("\n");
  const at = lines[line];
  if (at === undefined) return body;
  lines[line] = at.replace(
    /^((?:\s*>)*\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/,
    (_, lead: string, mark: string) => `${lead}${mark === " " ? "x" : " "}]`,
  );
  return lines.join("\n");
}

/**
 * Puts items in the order of `ids`, oldest first like the API. Items `ids` doesn't name, such as ones another device
 * just added, go at the newest end.
 */
export function inOrder(items: BoxItem[], ids: string[]): BoxItem[] {
  const rank = new Map(ids.map((id, i) => [id, i]));
  const known = items.filter((i) => rank.has(i.id));
  known.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...known, ...items.filter((i) => !rank.has(i.id))];
}
