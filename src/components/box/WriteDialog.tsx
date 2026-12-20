import { useRef, useState, type KeyboardEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Loader2, X } from "lucide-react";
import { FormatBar } from "@/components/box/FormatBar";
import { useMedia } from "@/lib/use-media";

const TIP_KEY = "box-write-tip";

function tipSeen() {
  try {
    return localStorage.getItem(TIP_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * The composer's draft on a full-screen sheet, for writing with Apple Pencil or typing without distractions. Scribble
 * turns handwriting into text in any text field, so this is a textarea made big: it keeps one size, so the field
 * never moves under the pen. With a mouse it's a centered column of readable width instead.
 */
export default function WriteDialog({
  value,
  onChange,
  onKeyDown,
  error,
  busy,
  onAdd,
  onClose,
}: {
  value: string;
  onChange: (value: string) => void;
  /** The composer's keys: list continuation, bold and italic, and ⌘↵ to add. */
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  error: string | null;
  busy: boolean;
  /** Adds the draft and returns whether it was added. */
  onAdd: () => Promise<boolean>;
  /** Closes the sheet. The draft stays in the composer. */
  onClose: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const touch = useMedia("(any-pointer: coarse)");
  const [tip, setTip] = useState(() => !tipSeen());
  const hideTip = () => {
    setTip(false);
    try {
      localStorage.setItem(TIP_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  const add = async () => {
    if (await onAdd()) onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // Focus the end of the draft, so writing or typing carries on from it.
            e.preventDefault();
            const el = field.current;
            if (!el) return;
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
          }}
        >
          <Dialog.Title className="sr-only">Write a note</Dialog.Title>
          <div className="flex items-center gap-2 px-3 pt-3">
            <button
              type="button"
              className="btn ic shrink-0"
              aria-label="Close"
              onClick={onClose}
            >
              <X className="size-4" />
            </button>
            <div className="min-w-0 flex-1">
              <FormatBar field={field} controls="write-field" />
            </div>
            <button
              type="button"
              className="btn pri shrink-0"
              disabled={busy || !value.trim()}
              onClick={() => void add()}
            >
              {busy ? (
                <Loader2 className="size-4 motion-safe:animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              Add
            </button>
          </div>
          <div className="relative m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-surface shadow-[0_0_0_1px_var(--line)]">
            <label htmlFor="write-field" className="sr-only">
              Note
            </label>
            <textarea
              id="write-field"
              ref={field}
              value={value}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "write-error" : undefined}
              placeholder={
                touch
                  ? "Write anywhere with Apple Pencil, or type…"
                  : "Type a note…"
              }
              // Safari's predicted text would sit on top of the handwriting. React has no type for it yet.
              {...{ writingsuggestions: "false" }}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void add();
                } else onKeyDown(e);
              }}
              // Important beats index.css's 16 px for fields on touch screens, which only stops Safari zooming in.
              // Only a pen needs the whole sheet to write on; typed lines stay short enough to read.
              className="min-h-0 w-full flex-1 resize-none border-0 pointer-fine:max-w-3xl pointer-fine:self-center bg-transparent px-5 py-4 text-[22px]! leading-[34px] text-text outline-none placeholder:text-sub/80 sm:px-7 sm:py-5"
            />
            {error && (
              <div id="write-error" role="alert" className="err mx-5 mb-3">
                {error}
              </div>
            )}
            {touch && tip && (
              <div className="m-3 mt-0 flex items-start gap-3 rounded-xl bg-background p-3 text-sm">
                <p className="m-0 flex-1 leading-snug">
                  <span className="font-medium">Apple Pencil gestures:</span>{" "}
                  <span className="muted">
                    scratch out a word to delete it, circle or underline to
                    select, touch and hold to make space, and draw a line
                    between letters to join or split them.
                  </span>
                </p>
                <button
                  type="button"
                  className="btn sm shrink-0"
                  onClick={hideTip}
                >
                  Got it
                </button>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
