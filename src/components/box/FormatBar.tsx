import type { RefObject } from "react";
import {
  Bold,
  Code,
  Heading,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  Strikethrough,
  TextQuote,
  type LucideIcon,
} from "lucide-react";
import {
  applyEdit,
  insertLink,
  toggleInline,
  toggleLines,
  type Edit,
} from "@/lib/markdown-edit";

const mac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);
const mod = mac ? "⌘" : "Ctrl+";

const TOOLS: {
  label: string;
  icon: LucideIcon;
  edit: (e: Edit) => Edit;
  gap?: boolean;
}[] = [
  { label: `Bold (${mod}B)`, icon: Bold, edit: (e) => toggleInline(e, "bold") },
  {
    label: `Italic (${mod}I)`,
    icon: Italic,
    edit: (e) => toggleInline(e, "italic"),
  },
  {
    label: "Strikethrough",
    icon: Strikethrough,
    edit: (e) => toggleInline(e, "strike"),
  },
  {
    label: "Heading",
    icon: Heading,
    edit: (e) => toggleLines(e, "heading"),
    gap: true,
  },
  { label: "Quote", icon: TextQuote, edit: (e) => toggleLines(e, "quote") },
  { label: "Code", icon: Code, edit: (e) => toggleInline(e, "code") },
  { label: "Link", icon: Link, edit: insertLink },
  {
    label: "Bulleted list",
    icon: List,
    edit: (e) => toggleLines(e, "bullet"),
    gap: true,
  },
  {
    label: "Numbered list",
    icon: ListOrdered,
    edit: (e) => toggleLines(e, "number"),
  },
  { label: "Checklist", icon: ListChecks, edit: (e) => toggleLines(e, "task") },
];

/** Buttons that add Markdown to a composer field around the selection. */
export function FormatBar({
  field,
  controls = "composer",
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  /** The field's ID. */
  controls?: string;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      aria-controls={controls}
      className="-mx-1 -mb-1 flex items-center overflow-x-auto [scrollbar-width:none]"
    >
      {TOOLS.map(({ label, icon: Icon, edit, gap }) => (
        <button
          key={label}
          type="button"
          className={gap ? "ib ml-2 shrink-0" : "ib shrink-0"}
          title={label}
          aria-label={label}
          // Keep focus, and the phone keyboard, in the composer.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const el = field.current;
            if (!el) return;
            applyEdit(
              el,
              edit({
                text: el.value,
                start: el.selectionStart,
                end: el.selectionEnd,
              }),
            );
          }}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
}
