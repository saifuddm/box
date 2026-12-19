import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "motion/react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { toast } from "sonner";
import {
  Clipboard,
  Clock,
  Command as CommandIcon,
  Link2,
  Loader2,
  Lock,
  Paperclip,
  Plus,
  Smartphone,
  StickyNote,
  Trash2,
} from "lucide-react";
import { HeaderLink, SiteHeader } from "@/components/SiteHeader";
import { BoxIcon } from "@/components/BoxIcon";
import { Chip, Rolling } from "@/components/motion/NumberChip";
import { LazyMascot } from "@/components/motion/LazyMascot";
import { useSfx } from "@/components/motion/useSfx";
import { useTheme } from "@/components/ThemeProvider";
import {
  shortcut,
  useCommands,
  usePageCommands,
  type PageCommand,
} from "@/components/command/useCommands";
import { celebrateFirstItem } from "@/lib/celebrate";
import { HandoffCard } from "@/components/box/HandoffCard";
import { ItemCard } from "@/components/box/ItemCard";
import { MoreMenu, type MenuItem } from "@/components/box/MoreMenu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { BoxItem } from "@/lib/api";
import { getClipboardFiles, isTypingTarget, useNow } from "@/lib/box-helpers";
import { containsHtmlElements } from "@/lib/markdown";
import { useMedia } from "@/lib/use-media";

const HOUR = 3600e3;
const MB = 1024 * 1024;
const spring = { type: "spring", bounce: 0.25, duration: 0.45 } as const;
const HTML_ERROR = "HTML isn't allowed in notes. Use Markdown instead.";

export interface BoxViewProps {
  name: string;
  passwordProtected: boolean;
  expiresAt: number;
  bytesUsed: number;
  maxBytes: number;
  maxItems: number;
  /** Oldest first, as the API returns them. The view shows newest first. */
  items: BoxItem[];
  /** The link another device opens. */
  shareUrl: string;
  /** The real box's ID, for loading images and files. The demo has none. */
  boxId?: string;
  /** Local object URLs for images this device just uploaded, by item ID. */
  previews?: Record<string, string>;
  /** Each returns whether the items were added; it reports its own errors. */
  addText: (text: string) => Promise<boolean>;
  addFiles?: (files: File[]) => Promise<boolean>;
  /** Without it, there's no handoff card or pairing code, as in the demo. */
  requestCode?: () => Promise<{ code: string; expiresAt: number }>;
  /** Throws with a message when the box couldn't be deleted. */
  deleteBox?: () => Promise<void>;
  onExpire?: () => void;
  /** Takes the handoff card's place when there is none, such as the demo's notice. */
  aside?: ReactNode;
}

/** The box page's layout: header with stats, composer, items, and the handoff card. Data and actions come in as props. */
export function BoxView(props: BoxViewProps) {
  const { name, items, addText, addFiles, requestCode, deleteBox, onExpire } =
    props;
  const phone = useMedia("(max-width: 640px)");
  const reduce = useReducedMotion();
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const handoff = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const { sfx, buzz } = useSfx();
  const { resolvedTheme } = useTheme();
  const { openMenu } = useCommands();
  // While this view is mounted, items only increase through adds made here (a reload remounts it), so each
  // increase gets a pop, and going from none to some gets the first-item celebration. This follows what was
  // actually added, even when part of a batch failed.
  const itemCount = useRef(items.length);
  useEffect(() => {
    const before = itemCount.current;
    itemCount.current = items.length;
    if (items.length <= before) return;
    sfx("pop");
    buzz(12);
    if (before > 0) return;
    // The demo has no box ID, so it celebrates once per device as "demo".
    void celebrateFirstItem(
      props.boxId ?? "demo",
      title.current,
      resolvedTheme,
    ).then((first) => {
      if (!first) return;
      sfx("chime");
      toast("Your box has its first item");
    });
  }, [items.length, sfx, buzz, props.boxId, resolvedTheme]);

  const now = useNow(1000);
  const left = Math.max(0, props.expiresAt - now);
  const hours = Math.floor(left / HOUR);
  const mins = Math.floor((left % HOUR) / 60e3);
  const secs = Math.floor((left % 60e3) / 1000);
  const lastHour = left < HOUR;

  const expired = left === 0;
  useEffect(() => {
    if (expired) onExpire?.();
  }, [expired, onExpire]);

  // Items present when the page opened don't get the arrival animation.
  const [initialIds] = useState(() => new Set(items.map((i) => i.id)));
  const newestFirst = useMemo(() => [...items].reverse(), [items]);

  // One add at a time. Anything that arrives meanwhile, such as a paste or a drop, is turned away with a message instead of vanishing.
  const busyRef = useRef(false);
  const run = useCallback(async (add: () => Promise<boolean>) => {
    if (busyRef.current) {
      toast("Still adding the last item. Try again in a moment.");
      return false;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      return await add();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const addFromClipboard = useCallback(
    async (files: File[], text: string) => {
      if (text && containsHtmlElements(text)) {
        toast.error(HTML_ERROR);
        return;
      }
      await run(async () => {
        let ok = true;
        if (files.length && addFiles) ok = await addFiles(files);
        if (ok && text) ok = await addText(text);
        return ok;
      });
    },
    [run, addFiles, addText],
  );

  const submit = async () => {
    const text = draft.trim();
    if (!text) return;
    if (containsHtmlElements(text)) {
      setDraftError(HTML_ERROR);
      return;
    }
    // Only clear what was sent: anything typed while it saved stays.
    const sent = draft;
    if (await run(() => addText(text)))
      setDraft((current) => (current === sent ? "" : current));
  };

  const pasteButton = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) await addFromClipboard([], text);
      else
        toast(
          "The clipboard has no text. Press ⌘V or Ctrl+V on the page to paste images and files.",
        );
    } catch {
      toast(
        "Allow clipboard access, or press ⌘V or Ctrl+V anywhere on the page.",
      );
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(props.shareUrl);
      sfx("tick");
      toast("Link copied");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };

  const showHandoff = () => {
    setHandoffOpen(true);
    handoff.current?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "center",
    });
  };

  // N focuses the composer, paste anywhere adds, and files dropped anywhere upload.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() !== "n" ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        isTypingTarget(e.target)
      )
        return;
      if (
        document.querySelector("[role=dialog],[role=alertdialog],[role=menu]")
      )
        return;
      e.preventDefault();
      composer.current?.focus();
    };
    const paste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target) || !e.clipboardData) return;
      const files = addFiles ? getClipboardFiles(e.clipboardData) : [];
      const text = e.clipboardData.getData("text/plain").trim();
      if (!files.length && !text) return;
      e.preventDefault();
      void addFromClipboard(files, text);
    };
    let depth = 0;
    const hasFiles = (e: DragEvent) =>
      Boolean(addFiles && e.dataTransfer?.types.includes("Files"));
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragOver(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length && addFiles) void run(() => addFiles(files));
    };
    window.addEventListener("keydown", key);
    window.addEventListener("paste", paste);
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("paste", paste);
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [addFiles, addFromClipboard, run]);

  const commands: PageCommand[] = [
    {
      id: "note",
      label: "Add a note",
      icon: <StickyNote className="size-4" />,
      hint: "N",
      run: () => composer.current?.focus(),
    },
    {
      id: "paste",
      label: "Paste from clipboard",
      icon: <Clipboard className="size-4" />,
      hint: shortcut("V"),
      run: () => void pasteButton(),
    },
    ...(addFiles
      ? [
          {
            id: "attach",
            label: "Attach files",
            icon: <Paperclip className="size-4" />,
            run: () => fileInput.current?.click(),
          },
        ]
      : []),
    {
      id: "link",
      label: "Copy box link",
      icon: <Link2 className="size-4" />,
      run: () => void copyLink(),
    },
    ...(requestCode
      ? [
          {
            id: "code",
            label: "Show pairing code",
            icon: <Smartphone className="size-4" />,
            run: showHandoff,
          },
        ]
      : []),
    ...(deleteBox
      ? [
          {
            id: "delete",
            label: "Delete this box…",
            icon: <Trash2 className="size-4" />,
            danger: true,
            run: () => setConfirmDelete(true),
          },
        ]
      : []),
  ];
  usePageCommands(name, commands);

  const menu: MenuItem[] = [
    {
      label: "Copy link",
      icon: <Link2 className="size-4" />,
      run: () => void copyLink(),
    },
    ...(requestCode
      ? [
          {
            label: "Show pairing code",
            icon: <Smartphone className="size-4" />,
            run: showHandoff,
          },
        ]
      : []),
    {
      label: "All commands",
      icon: <CommandIcon className="size-4" />,
      run: () => {
        // Focus the menu button first, so closing the command menu returns there instead of to a removed menu item.
        moreButton.current?.focus();
        openMenu();
      },
    },
    ...(deleteBox
      ? [
          {
            label: "Delete box…",
            icon: <Trash2 className="size-4" />,
            danger: true,
            separatorBefore: true,
            run: () => setConfirmDelete(true),
          },
        ]
      : []),
  ];

  const handoffCard = requestCode && (
    <HandoffCard
      url={props.shareUrl}
      requestCode={requestCode}
      onClose={phone ? () => setHandoffOpen(false) : undefined}
    />
  );

  return (
    <div className="mx-auto max-w-[1120px] px-4 pb-12 sm:px-7 sm:pb-16">
      <SiteHeader>
        <HeaderLink to="/">New box</HeaderLink>
      </SiteHeader>

      <div className="flex items-start gap-4 pt-3 pb-4 sm:items-end sm:pt-7 sm:pb-[22px]">
        <div className="min-w-0 flex-1">
          <h1
            ref={title}
            className="m-0 font-mono text-[28px] leading-8 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-[34px] sm:leading-10"
          >
            {props.passwordProtected && (
              <Lock
                className="mr-2 inline size-[22px] align-middle text-sub"
                aria-label="Locked with a password"
              />
            )}
            {name}
          </h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Chip
              tone={left < 600e3 ? "crit" : lastHour ? "warn" : undefined}
              icon={<Clock className="size-[13px]" />}
            >
              <NumberFlowGroup>
                <span className="inline-flex items-baseline gap-1">
                  {hours > 0 && <NumberFlow value={hours} suffix="h" />}
                  <NumberFlow
                    value={mins}
                    suffix="m"
                    format={{ minimumIntegerDigits: hours > 0 ? 2 : 1 }}
                  />
                  {lastHour && (
                    <Rolling
                      fast
                      value={secs}
                      suffix="s"
                      format={{ minimumIntegerDigits: 2 }}
                    />
                  )}
                  <span>left</span>
                </span>
              </NumberFlowGroup>
            </Chip>
            <Chip>
              <NumberFlow
                value={items.length}
                suffix={` of ${props.maxItems} items`}
              />
            </Chip>
            <Chip>
              {props.bytesUsed < MB ? (
                <NumberFlow
                  value={props.bytesUsed / 1024}
                  format={{ maximumFractionDigits: 1 }}
                  suffix={` KB of ${Math.round(props.maxBytes / MB)} MB`}
                />
              ) : (
                <NumberFlow
                  value={props.bytesUsed / MB}
                  format={{
                    maximumFractionDigits: 1,
                    minimumFractionDigits: 1,
                  }}
                  suffix={` MB of ${Math.round(props.maxBytes / MB)} MB`}
                />
              )}
            </Chip>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!phone && (
            <button
              type="button"
              className="btn"
              onClick={() => void copyLink()}
            >
              <Link2 className="size-4" /> Copy link
            </button>
          )}
          <MoreMenu items={menu} buttonRef={moreButton} />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 min-[821px]:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {phone && handoffCard && (
            <div ref={handoff}>
              <LayoutGroup>
                <AnimatePresence mode="popLayout" initial={false}>
                  {!handoffOpen ? (
                    <motion.button
                      key="button"
                      layoutId="handoff"
                      type="button"
                      className="btn pri mb-3.5 h-[46px] w-full rounded-xl"
                      transition={spring}
                      onClick={() => setHandoffOpen(true)}
                    >
                      <motion.span
                        layout="position"
                        className="inline-flex items-center gap-2"
                      >
                        <Smartphone className="size-4" /> Open on another device
                      </motion.span>
                    </motion.button>
                  ) : (
                    <motion.div
                      key="card"
                      layoutId="handoff"
                      className="mb-3.5 rounded-2xl"
                      transition={spring}
                    >
                      {handoffCard}
                    </motion.div>
                  )}
                </AnimatePresence>
              </LayoutGroup>
            </div>
          )}

          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label htmlFor="composer" className="sr-only">
              Add a note or link
            </label>
            <textarea
              id="composer"
              ref={composer}
              value={draft}
              aria-invalid={Boolean(draftError)}
              aria-describedby={draftError ? "composer-error" : undefined}
              placeholder={
                phone
                  ? "Type a note or paste a link…"
                  : addFiles
                    ? "Type a note, paste a link, or drop files anywhere…   (N to focus)"
                    : "Type a note or paste a link…   (N to focus)"
              }
              onChange={(e) => {
                setDraft(e.target.value);
                setDraftError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submit();
                }
              }}
              className="min-h-16 w-full resize-y rounded-[10px] border-0 bg-background px-3 py-2.5 text-[15px] leading-[22px] text-text outline-none placeholder:text-sub/80 focus:shadow-[0_0_0_2px_var(--mauve)]"
            />
            {draftError && (
              <div id="composer-error" role="alert" className="err">
                {draftError}
              </div>
            )}
            <div className="flex items-center gap-2">
              {addFiles && (
                <>
                  <button
                    type="button"
                    className={phone ? "btn ic" : "btn"}
                    aria-label="Attach files"
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                  >
                    <Paperclip className="size-4" />
                    {!phone && "Attach"}
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      if (files.length) void run(() => addFiles(files));
                    }}
                  />
                </>
              )}
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void pasteButton()}
              >
                <Clipboard className="size-4" /> Paste
              </button>
              <span className="flex-1" />
              {!phone && <span className="muted">⌘↵</span>}
              <motion.button
                type="submit"
                className="btn pri"
                disabled={busy || !draft.trim()}
                whileTap={{ scale: 0.95 }}
              >
                {busy ? (
                  <Loader2 className="size-4 motion-safe:animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}{" "}
                Add
              </motion.button>
            </div>
          </form>

          <div className="mt-4">
            {items.length === 0 ? (
              <EmptyState files={Boolean(addFiles)} />
            ) : (
              <ul
                className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2.5 p-0"
                aria-label={`Items in ${name}`}
              >
                <AnimatePresence initial={false}>
                  {newestFirst.map((item) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      boxId={props.boxId}
                      preview={props.previews?.[item.id]}
                      fresh={!initialIds.has(item.id)}
                      now={now}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </div>
        </div>
        {!phone && handoffCard ? (
          <div ref={handoff} className="max-[821px]:order-first">
            {handoffCard}
          </div>
        ) : (
          props.aside && (
            <div className="max-[821px]:order-first">{props.aside}</div>
          )
        )}
      </div>

      <AnimatePresence>
        {dragOver && (
          <motion.div
            aria-hidden
            className="pointer-events-none fixed inset-3 z-40 grid place-items-center content-center gap-2 rounded-[20px] border-2 border-dashed border-mauve bg-background/90 text-lg font-semibold text-mauve backdrop-blur-[3px]"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.16 }}
          >
            <LazyMascot mood="over" size={140} follow={false} />
            Drop to add it to {name}
          </motion.div>
        )}
      </AnimatePresence>

      {deleteBox && (
        <AlertDialog
          open={confirmDelete}
          onOpenChange={(open) => {
            if (deleting) return;
            setConfirmDelete(open);
            setDeleteError(null);
          }}
        >
          <AlertDialogContent
            onCloseAutoFocus={(e) => {
              // The dialog opens from the menu, so focus goes back to the menu's button.
              e.preventDefault();
              moreButton.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Delete /{name}?</AlertDialogTitle>
              <AlertDialogDescription>
                This immediately removes the box and all its uploaded files.
                This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleteError && (
              <div role="alert" className="err">
                {deleteError}
              </div>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleting}
                className="bg-destructive text-white hover:bg-destructive/90"
                onClick={async (e) => {
                  e.preventDefault();
                  setDeleting(true);
                  setDeleteError(null);
                  try {
                    await deleteBox();
                    sfx("swish");
                    buzz(20);
                  } catch (err) {
                    setDeleteError(
                      err instanceof Error
                        ? err.message
                        : "Could not delete this box.",
                    );
                    setDeleting(false);
                  }
                }}
              >
                {deleting ? (
                  <Loader2 className="size-4 motion-safe:animate-spin" />
                ) : (
                  "Delete box"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

function EmptyState({ files }: { files: boolean }) {
  return (
    <div className="rounded-2xl border-[1.5px] border-dashed border-line2 p-[22px] text-sub">
      <span className="tile size-11 rounded-xl">
        <BoxIcon size={30} />
      </span>
      <div className="mt-2.5 text-[15px] font-semibold text-text">
        This box is empty
      </div>
      <div className="mt-1 max-w-[48ch]">
        {files
          ? "Type above, press ⌘V anywhere, or drop files on the page. Everything shows up on your other devices."
          : "Type above or press ⌘V anywhere to add a note."}
      </div>
    </div>
  );
}
