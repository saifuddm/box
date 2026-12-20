import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import {
  animate,
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import ReactMarkdown, {
  type Components,
  type ExtraProps,
} from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Download,
  File as FileIcon,
  GripVertical,
  Link2,
  Loader2,
  PencilLine,
  Trash2,
  X,
} from "lucide-react";
import {
  formatBytes,
  getItemSignedUrl,
  type BoxItem,
  type LinkMeta,
} from "@/lib/api";
import { asLink, copyText, timeAgo } from "@/lib/box-helpers";
import { copyImageToClipboard } from "@/utils/imageClipboard";
import { useSfx } from "@/components/motion/useSfx";
import { cn } from "@/lib/utils";

const spring = { type: "spring", bounce: 0.25, duration: 0.45 } as const;

/** Signed image links by item ID, so a remounted card shows its image without fetching a new link. */
const signedLinks = new Map<string, { url: string; expiresAt: number }>();
function liveLink(itemId: string) {
  const link = signedLinks.get(itemId);
  return link && link.expiresAt - 60e3 > Date.now() ? link : null;
}
/** Requests in flight, so a card that remounts while its link loads waits for the same request. */
const signing = new Map<string, Promise<{ url: string; expiresAt: number }>>();
function signedLink(boxId: string, itemId: string) {
  let request = signing.get(itemId);
  if (!request) {
    request = getItemSignedUrl(boxId, itemId).then((s) => {
      signedLinks.set(itemId, s);
      return s;
    });
    signing.set(itemId, request);
    const done = () => signing.delete(itemId);
    request.then(done, done);
  }
  return request;
}

/** What sorting gives a row once dnd-kit has loaded (see SortableList). */
export interface SortHandle {
  setNodeRef: (el: HTMLElement | null) => void;
  gripRef: (el: HTMLElement | null) => void;
  gripProps: ButtonHTMLAttributes<HTMLButtonElement>;
  style: CSSProperties;
  dragging: boolean;
}

/** A picture the Sketch button made. Only those saved since editing arrived hold their strokes. */
function isSketch(item: BoxItem) {
  return (
    item.kind === "image" &&
    item.filename === "Sketch.png" &&
    item.mimeType === "image/png"
  );
}

async function download(boxId: string, item: BoxItem) {
  try {
    const signed = await getItemSignedUrl(boxId, item.id, { download: true });
    const a = document.createElement("a");
    a.href = signed.url;
    a.download = item.filename ?? "file";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    toast.error(`Couldn't download ${item.filename ?? "the file"}. Try again.`);
  }
}

/** Copy button whose icon turns into a check for a moment. */
function CopyButton({
  label,
  onCopy,
}: {
  label: string;
  onCopy: () => Promise<boolean>;
}) {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  const { sfx } = useSfx();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="ib"
      aria-label={label}
      onClick={async () => {
        if (!(await onCopy())) {
          toast.error("Couldn't copy. Allow clipboard access and try again.");
          return;
        }
        sfx("tick");
        setDone(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setDone(false), 1400);
      }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={done ? "done" : "copy"}
          className={cn("grid", done && "text-green")}
          initial={{ scale: 0.4, opacity: 0, rotate: -30 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          exit={{ scale: 0.4, opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          {done ? <Check className="size-4" /> : <Copy className="size-4" />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/**
 * Ticks or unticks the task on a line of the note, counting from 0. TaskListItem reads it from here, so the Markdown
 * components never change between renders and a toggle keeps its focus when the note changes.
 */
const ToggleTask = createContext<((line: number) => void) | null>(null);

type HastElement = NonNullable<ExtraProps["node"]>;

/** Whether a task is ticked. A loose list puts the checkbox in the item's first paragraph; nested lists don't count. */
function isTicked(li: HastElement): boolean {
  const first = li.children.find((c) => c.type === "element");
  const holders =
    first?.type === "element" && first.tagName === "p" ? [li, first] : [li];
  for (const holder of holders)
    for (const c of holder.children)
      if (c.type === "element" && c.tagName === "input")
        return Boolean(c.properties.checked);
  return false;
}

/**
 * A task ("- [ ]" or "- [x]") as a toggle beside its text: the tick draws in and a line sweeps through the text. The
 * text stays outside the button, so its links work and a nested list stays a list.
 */
function TaskListItem({
  node,
  className,
  children,
}: ComponentProps<"li"> & ExtraProps) {
  const toggle = useContext(ToggleTask);
  const labelId = useId();
  // With reduced motion, the tick and strike appear at once.
  const reduce = useReducedMotion();
  const timing = (duration: number, delay = 0) =>
    reduce ? { duration: 0 } : { duration, delay };
  const line = node?.position?.start.line;
  if (!toggle || !node || !line || !className?.includes("task-list-item"))
    return <li className={className}>{children}</li>;
  const on = isTicked(node);
  const parts = Children.toArray(children);
  const nested = parts.filter(
    (c) => isValidElement(c) && (c.type === "ul" || c.type === "ol"),
  );
  return (
    <li className="task-list-item">
      <div className="flex items-start gap-2.5 py-[3px]">
        <button
          type="button"
          className="ck"
          aria-pressed={on}
          aria-labelledby={labelId}
          onClick={() => toggle(line - 1)}
        >
          <motion.span
            className="bx"
            initial={false}
            animate={{
              backgroundColor: on ? "var(--mauve)" : "rgba(0,0,0,0)",
              scale: on ? [1, 1.15, 1] : 1,
            }}
            transition={timing(0.25)}
            style={{
              boxShadow: on ? "none" : "inset 0 0 0 1.5px var(--line2)",
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden>
              <motion.path
                d="M20 6 9 17l-5-5"
                initial={false}
                animate={{ pathLength: on ? 1 : 0 }}
                transition={timing(0.22, on ? 0.05 : 0)}
              />
            </svg>
          </motion.span>
        </button>
        <div id={labelId} className={cn("tx min-w-0", on && "text-sub")}>
          {parts.filter((c) => !nested.includes(c))}
          <motion.i
            aria-hidden
            initial={false}
            animate={{ scaleX: on ? 1 : 0 }}
            transition={timing(0.25, on ? 0.08 : 0)}
          />
        </div>
      </div>
      {nested}
    </li>
  );
}

// TaskListItem draws its own box in place of the checkbox.
const taskComponents: Components = { input: () => null, li: TaskListItem };

function NoteBody({
  body,
  onToggle,
}: {
  body: string;
  /** Ticks or unticks the task on this line, counting from 0. Without it, tasks show as read-only checkboxes. */
  onToggle?: (line: number) => void;
}) {
  return (
    <div className="prose prose-sm max-w-none min-w-0 text-[15px] leading-[22px] text-text [overflow-wrap:anywhere] dark:prose-invert prose-headings:text-text prose-p:my-1 prose-a:text-mauve prose-a:underline-offset-4 prose-table:block prose-table:overflow-x-auto prose-pre:max-w-full prose-pre:overflow-x-auto prose-pre:[overflow-wrap:normal] [&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0 [&_.task-list-item]:my-0 [&_.task-list-item]:pl-0 [&_.task-list-item>input]:mr-2">
      <ToggleTask.Provider value={onToggle ?? null}>
        <ReactMarkdown
          // A single Enter in a note is a line break, as people expect from a plain text box.
          remarkPlugins={[remarkGfm, remarkBreaks]}
          rehypePlugins={[rehypeSanitize]}
          components={onToggle ? taskComponents : undefined}
          skipHtml
        >
          {body}
        </ReactMarkdown>
      </ToggleTask.Provider>
    </div>
  );
}

function LinkBody({ url, meta }: { url: string; meta: LinkMeta | null }) {
  const [broken, setBroken] = useState(false);
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // keep the raw text
  }
  // Until the Worker has fetched the page, or when it found nothing, the card shows the bare link.
  const unfurled = Boolean(meta && (meta.title || meta.siteName || meta.image));
  const image = meta?.image && !broken ? meta.image : null;
  return (
    <div
      className={cn(
        "grid items-center gap-3",
        unfurled
          ? "grid-cols-[64px_minmax(0,1fr)]"
          : "grid-cols-[48px_minmax(0,1fr)]",
      )}
    >
      {image ? (
        <img
          src={image}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          draggable={false}
          onError={() => setBroken(true)}
          className="size-16 rounded-[10px] bg-chip object-cover"
        />
      ) : (
        <span
          className={cn(
            "grid place-items-center rounded-[10px] bg-mauve/14 text-mauve",
            unfurled ? "size-16" : "size-12",
          )}
        >
          <Link2 className="size-5" />
        </span>
      )}
      <div className="grid min-w-0 gap-0.5">
        {unfurled ? (
          <>
            <span className="text-[13px] text-sub [overflow-wrap:anywhere]">
              {meta?.siteName ?? host}
            </span>
            <span className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">
              {meta?.title ?? host}
            </span>
          </>
        ) : (
          <span className="font-semibold [overflow-wrap:anywhere]">{host}</span>
        )}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-[13px] text-mauve underline-offset-4 [overflow-wrap:anywhere] hover:underline"
        >
          {url}
        </a>
      </div>
    </div>
  );
}

function ImageBody({
  boxId,
  item,
  preview,
}: {
  boxId: string;
  item: BoxItem;
  preview?: string;
}) {
  // A local preview never expires; a signed URL lasts 10 minutes, so `expiresAt` (ms) says when to fetch another.
  // A card that remounts, such as when sorting loads, reuses its link so the image doesn't load again.
  const [signed, setSigned] = useState<{
    url: string;
    expiresAt: number;
  } | null>(() =>
    preview ? { url: preview, expiresAt: Infinity } : liveLink(item.id),
  );
  const [failed, setFailed] = useState(false);
  const url = signed?.url ?? null;
  useEffect(() => {
    if (preview || liveLink(item.id)) return;
    let live = true;
    signedLink(boxId, item.id).then(
      (s) => live && setSigned(s),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [boxId, item.id, preview]);

  const open = (e: MouseEvent) => {
    if (!signed || signed.expiresAt - 30e3 > Date.now()) return;
    // The link has expired. Open the tab now, while the click still counts, and point it at a fresh link.
    e.preventDefault();
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    getItemSignedUrl(boxId, item.id).then(
      (fresh) => {
        signedLinks.set(item.id, fresh);
        setSigned(fresh);
        if (tab) tab.location.href = fresh.url;
      },
      () => {
        tab?.close();
        toast.error(
          `Couldn't open ${item.filename ?? "the image"}. Try again.`,
        );
      },
    );
  };
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3">
      {url && !failed ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open ${item.filename ?? "image"}`}
          onClick={open}
        >
          <img
            src={url}
            alt=""
            draggable={false}
            onError={() => setFailed(true)}
            // From the top, so a long sketch shows where it starts rather than blank paper from its middle.
            className="size-16 rounded-[10px] bg-chip object-cover object-top"
          />
        </a>
      ) : (
        <span className="grid size-16 place-items-center rounded-[10px] bg-chip text-sub">
          {failed ? (
            "!"
          ) : (
            <Loader2 className="size-4 motion-safe:animate-spin" />
          )}
        </span>
      )}
      <FileName item={item} />
    </div>
  );
}

function FileName({ item }: { item: BoxItem }) {
  return (
    <div className="min-w-0">
      <div className="font-semibold [overflow-wrap:anywhere]">
        {item.filename}
      </div>
      <span className="font-mono text-[13px] text-sub">
        {formatBytes(item.sizeBytes)}
      </span>
    </div>
  );
}

/**
 * One item in a box: its content, when it was added, and copy, download, and delete. New items spring in with a
 * fading ring. Its grip sorts it once dnd-kit has loaded, and on touch screens it swipes left to delete.
 */
export function ItemCard({
  item,
  boxId,
  preview,
  fresh,
  now,
  label,
  sort,
  onGripIntent,
  sortLoading,
  onGripDown,
  onDelete,
  onToggle,
  onEdit,
}: {
  item: BoxItem;
  /** The real box the item lives in. The demo has none, so it shows notes only. */
  boxId?: string;
  /** A local object URL for an image this device just uploaded. */
  preview?: string;
  fresh: boolean;
  now: number;
  /** A short name for the item, for its buttons' labels. */
  label: string;
  /** Missing until dnd-kit has loaded. */
  sort?: SortHandle;
  /** Someone is about to use the grip, so sorting should load now. */
  onGripIntent?: () => void;
  /** Sorting is loading after onGripIntent. */
  sortLoading?: boolean;
  /** A press on the grip before sorting has loaded. */
  onGripDown?: (e: PointerEvent<HTMLButtonElement>) => void;
  onDelete: () => void;
  onToggle?: (line: number) => void;
  /** Opens a sketch to edit. Missing when the box can't replace items, as in the demo. */
  onEdit?: () => void;
}) {
  const link = item.kind === "text" ? asLink(item.body) : null;
  const reduce = useReducedMotion();
  const controls = useDragControls();
  const x = useMotionValue(0);
  const reveal = useTransform(x, [-120, -16], [1, 0]);
  const labelScale = useTransform(x, [-140, -60], [1.1, 0.8]);
  const remove = () => {
    if (reduce) onDelete();
    else void animate(x, -600, { duration: 0.2 }).then(onDelete);
  };
  return (
    <motion.li
      ref={sort?.setNodeRef}
      data-item-id={item.id}
      style={sort?.style}
      initial={fresh ? { opacity: 0, height: 0 } : false}
      animate={{ opacity: 1, height: "auto" }}
      // With reduced motion, cards appear and go at once.
      exit={{
        opacity: 0,
        height: 0,
        transition: { duration: reduce ? 0 : 0.2 },
      }}
      transition={reduce ? { duration: 0 } : spring}
      className="relative min-w-0"
    >
      {/* Padding instead of the list's gap, so a card collapsing to nothing takes its gap with it. */}
      <div className="pb-2.5">
        <div
          className={cn(
            "relative overflow-hidden rounded-[14px]",
            sort?.dragging &&
              "shadow-[0_0_0_2px_var(--mauve),0_16px_32px_-12px_rgb(0_0_0/0.3)]",
          )}
        >
          <motion.div
            aria-hidden
            style={{ opacity: reveal }}
            className="absolute inset-0 flex items-center justify-end rounded-[14px] bg-red pr-[18px] text-sm font-semibold text-white dark:text-[#24273a]"
          >
            <motion.span
              style={{ scale: labelScale }}
              className="inline-flex items-center gap-1.5"
            >
              <Trash2 className="size-4" /> Delete
            </motion.span>
          </motion.div>
          <motion.div
            style={{ x }}
            drag="x"
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ left: -220, right: 0 }}
            dragElastic={{ left: 0.2, right: 0.05 }}
            // No coasting after release, so the card only settles where onDragEnd sends it.
            dragMomentum={false}
            onDragEnd={(_, info) => {
              if (info.offset.x < -110 || info.velocity.x < -700) remove();
              else if (reduce) x.set(0);
              else
                void animate(x, 0, {
                  type: "spring",
                  bounce: 0.35,
                  duration: 0.4,
                });
            }}
            className="relative grid touch-pan-y grid-cols-[28px_minmax(0,1fr)] gap-1 rounded-[14px] bg-surface pt-3 pr-3.5 pb-2.5 pl-1.5 shadow-[inset_0_0_0_1px_var(--line)]"
          >
            {fresh && (
              <motion.span
                aria-hidden
                initial={{ opacity: 1 }}
                animate={{ opacity: 0 }}
                transition={{ delay: 0.6, duration: 1.2 }}
                className="pointer-events-none absolute inset-0 rounded-[14px] shadow-[inset_0_0_0_2px_var(--mauve)]"
              />
            )}
            <button
              ref={sort?.gripRef}
              type="button"
              className="grip"
              aria-label={`Reorder ${label}`}
              aria-busy={sortLoading || undefined}
              onPointerEnter={onGripIntent}
              onFocus={onGripIntent}
              onPointerDown={sort ? undefined : onGripDown}
              {...sort?.gripProps}
            >
              {sortLoading ? (
                <Loader2 className="size-4 motion-safe:animate-spin" />
              ) : (
                <GripVertical className="size-4" />
              )}
            </button>
            {/* Touch and pen swipe the card; a mouse selects text instead, and deletes with the × button. */}
            <div
              className="grid min-w-0 gap-1.5"
              onPointerDown={(e) => {
                if (
                  e.pointerType === "mouse" ||
                  (e.target as HTMLElement).closest("button,a")
                )
                  return;
                controls.start(e);
              }}
            >
              {link ? (
                <LinkBody url={link} meta={item.linkMeta} />
              ) : item.kind === "text" ? (
                <NoteBody body={item.body ?? ""} onToggle={onToggle} />
              ) : item.kind === "image" && boxId ? (
                <ImageBody boxId={boxId} item={item} preview={preview} />
              ) : (
                <div className="flex items-center gap-2.5">
                  <FileIcon className="size-5 flex-none text-sub" />
                  <FileName item={item} />
                </div>
              )}
              <div className="flex items-center gap-0.5 border-t border-line pt-1.5 text-xs text-sub">
                <span>Added {timeAgo(item.createdAt, now)}</span>
                <span className="flex-1" />
                {onEdit && isSketch(item) && (
                  <button
                    type="button"
                    className="ib"
                    aria-label="Edit sketch"
                    title="Edit sketch"
                    onClick={onEdit}
                  >
                    <PencilLine className="size-4" />
                  </button>
                )}
                {item.kind !== "text" && boxId && (
                  <button
                    type="button"
                    className="ib"
                    aria-label={`Download ${item.filename ?? "file"}`}
                    onClick={() => void download(boxId, item)}
                  >
                    <Download className="size-4" />
                  </button>
                )}
                {item.kind === "text" ? (
                  <CopyButton
                    label={link ? "Copy link" : "Copy note"}
                    onCopy={() => copyText(link ?? item.body ?? "")}
                  />
                ) : item.kind === "image" && boxId ? (
                  <CopyButton
                    label="Copy image"
                    onCopy={async () => {
                      try {
                        // A fresh signed URL, so the fallback never copies a local blob: link or an expired one.
                        const { url } = await getItemSignedUrl(boxId, item.id);
                        await copyImageToClipboard(url, {
                          onFallback: () =>
                            toast("Image link copied", {
                              description:
                                "This browser can't copy images, so the link was copied instead.",
                            }),
                        });
                        return true;
                      } catch {
                        return false;
                      }
                    }}
                  />
                ) : null}
                <button
                  type="button"
                  className="ib"
                  aria-label={`Delete ${label}`}
                  onClick={remove}
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </motion.li>
  );
}
