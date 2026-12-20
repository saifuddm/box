/** Text in the composer with its selection. `start` and `end` are offsets into `text`, as on a textarea. */
export type Edit = { text: string; start: number; end: number };

/** Inline styles that wrap the selection in a marker. */
export type InlineStyle = "bold" | "italic" | "strike" | "code";
/** Styles that put a prefix on each selected line. */
export type LineStyle = "heading" | "quote" | "bullet" | "number" | "task";

const MARKERS: Record<InlineStyle, string> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

/** A list marker at the start of a line: indent, "-", "*", "+", or "1.", then an optional task box. */
const LIST = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?/;

/**
 * Wraps the selection in the style's marker, or unwraps it when the marker already surrounds it. With nothing
 * selected, inserts a pair of markers and puts the caret between them. Code over several lines becomes a fenced block.
 */
export function toggleInline(
  { text, start, end }: Edit,
  style: InlineStyle,
): Edit {
  const sel = text.slice(start, end);
  if (style === "code" && sel.includes("\n")) {
    const before = start > 0 && text[start - 1] !== "\n" ? "\n" : "";
    const after = end < text.length && text[end] !== "\n" ? "\n" : "";
    const open = `${before}\`\`\`\n`;
    return {
      text: `${text.slice(0, start)}${open}${sel}\n\`\`\`${after}${text.slice(end)}`,
      start: start + open.length,
      end: start + open.length + sel.length,
    };
  }
  const m = MARKERS[style];
  const n = m.length;
  // Italic's "*" also ends bold's "**", so "**x**" counts as italic only inside "***x***".
  const wrapped = (a: string, b: string) =>
    a.endsWith(m) &&
    b.startsWith(m) &&
    (style !== "italic" || a.endsWith("***") || !a.endsWith("**"));
  // The marker sits just outside the selection.
  if (wrapped(text.slice(0, start), text.slice(end)))
    return {
      text: text.slice(0, start - n) + sel + text.slice(end + n),
      start: start - n,
      end: end - n,
    };
  // The selection includes the marker.
  if (
    sel.length >= 2 * n &&
    sel.startsWith(m) &&
    sel.endsWith(m) &&
    (style !== "italic" || sel.startsWith("***") || !sel.startsWith("**"))
  )
    return {
      text: text.slice(0, start) + sel.slice(n, -n) + text.slice(end),
      start,
      end: end - 2 * n,
    };
  return {
    text: `${text.slice(0, start)}${m}${sel}${m}${text.slice(end)}`,
    start: start + n,
    end: end + n,
  };
}

/** Turns the selection into a link and selects the part left to fill in: the address, or the text when it's a URL. */
export function insertLink({ text, start, end }: Edit): Edit {
  const sel = text.slice(start, end);
  const head = text.slice(0, start);
  const tail = text.slice(end);
  if (/^https?:\/\/\S+$/.test(sel.trim()))
    return {
      text: `${head}[](${sel.trim()})${tail}`,
      start: start + 1,
      end: start + 1,
    };
  const label = sel || "text";
  const at = start + label.length + 3;
  return {
    text: `${head}[${label}](https://)${tail}`,
    start: sel ? at : start + 1,
    end: sel ? at + 8 : start + 1 + label.length,
  };
}

/**
 * Puts the style's prefix on every selected line, or removes it when every line already has it. List styles replace
 * each other, so the checklist button turns "- milk" into "- [ ] milk". Blank lines in a longer selection stay blank.
 */
export function toggleLines(
  { text, start, end }: Edit,
  style: LineStyle,
): Edit {
  const from = text.lastIndexOf("\n", start - 1) + 1;
  // A selection that ends at the start of a line doesn't include that line.
  const stop = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const next = text.indexOf("\n", stop);
  const to = next === -1 ? text.length : next;
  const lines = text.slice(from, to).split("\n");
  const used = lines.length > 1 ? lines.filter((l) => l.trim()) : lines;

  const has = (l: string): boolean => {
    if (style === "heading") return /^#{1,6}\s/.test(l);
    if (style === "quote") return /^>\s?/.test(l);
    const list = LIST.exec(l);
    if (!list) return false;
    if (style === "task") return Boolean(list[4]);
    return !list[4] && /\d/.test(list[2]) === (style === "number");
  };
  const remove = !used.length || used.every(has);

  let n = 0;
  const out = lines.map((l) => {
    if (lines.length > 1 && !l.trim()) return l;
    if (style === "heading")
      return remove
        ? l.replace(/^#{1,6}\s+/, "")
        : `## ${l.replace(/^#{1,6}\s+/, "")}`;
    if (style === "quote") return remove ? l.replace(/^>\s?/, "") : `> ${l}`;
    const list = LIST.exec(l);
    const indent = list?.[1] ?? "";
    const rest = list ? l.slice(list[0].length) : l;
    if (remove) return indent + rest;
    n += 1;
    const marker =
      style === "number" ? `${n}. ` : style === "task" ? "- [ ] " : "- ";
    return indent + marker + rest;
  });

  const block = out.join("\n");
  const result = text.slice(0, from) + block + text.slice(to);
  // A caret with nothing selected follows its line's change in length; a selection covers the changed lines.
  if (start === end) {
    const at = Math.max(from, start + out[0].length - lines[0].length);
    return { text: result, start: at, end: at };
  }
  return { text: result, start: from, end: from + block.length };
}

/**
 * What Enter does inside a list: continue it on the next line with a new marker, an unticked box for a task, or end
 * it when the current item is empty. Returns null when the caret isn't in a list item, so Enter works as usual.
 */
export function continueList({ text, start, end }: Edit): Edit | null {
  if (start !== end) return null;
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const line = text.slice(from, start);
  const list = LIST.exec(line);
  if (!list) return null;
  // An empty item ends the list: its marker becomes a blank line, so what comes next starts a new paragraph instead
  // of joining the last item.
  if (
    !line.slice(list[0].length).trim() &&
    !text.slice(start).split("\n")[0].trim()
  ) {
    const to = text.indexOf("\n", start);
    const stop = to === -1 ? text.length : to;
    const gap = from > 0 ? "\n" : "";
    const at = from + gap.length;
    return {
      text: text.slice(0, from) + gap + text.slice(stop),
      start: at,
      end: at,
    };
  }
  const [, indent, marker, gap, task] = list;
  const num = /^(\d+)([.)])$/.exec(marker);
  const next = num ? `${Number(num[1]) + 1}${num[2]}` : marker;
  const insert = `\n${indent}${next}${gap}${task ? "[ ] " : ""}`;
  return {
    text: text.slice(0, start) + insert + text.slice(end),
    start: start + insert.length,
    end: start + insert.length,
  };
}

/**
 * Puts an edit into the textarea as typing would, so the browser's undo can take it back and React's onChange sees it.
 * Only the changed middle is replaced, which keeps the undo step small.
 */
export function applyEdit(field: HTMLTextAreaElement, edit: Edit) {
  const old = field.value;
  let head = 0;
  while (
    head < old.length &&
    head < edit.text.length &&
    old[head] === edit.text[head]
  )
    head++;
  let tail = 0;
  while (
    tail < old.length - head &&
    tail < edit.text.length - head &&
    old[old.length - 1 - tail] === edit.text[edit.text.length - 1 - tail]
  )
    tail++;
  const insert = edit.text.slice(head, edit.text.length - tail);
  field.focus();
  field.setSelectionRange(head, old.length - tail);
  const typed = insert
    ? document.execCommand("insertText", false, insert)
    : head === old.length - tail || document.execCommand("delete");
  if (!typed || field.value !== edit.text) {
    // Without execCommand, set the value the way React notices it.
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(field, edit.text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  field.setSelectionRange(edit.start, edit.end);
}
