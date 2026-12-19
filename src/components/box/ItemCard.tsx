import { useEffect, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Download,
  File as FileIcon,
  Link2,
  Loader2,
} from "lucide-react";
import { formatBytes, getItemSignedUrl, type BoxItem } from "@/lib/api";
import { asLink, timeAgo } from "@/lib/box-helpers";
import { copyImageToClipboard } from "@/utils/imageClipboard";
import { useSfx } from "@/components/motion/useSfx";
import { cn } from "@/lib/utils";

const spring = { type: "spring", bounce: 0.25, duration: 0.45 } as const;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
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

function NoteBody({ body }: { body: string }) {
  return (
    <div className="prose prose-sm max-w-none min-w-0 text-[15px] leading-[22px] text-text [overflow-wrap:anywhere] dark:prose-invert prose-headings:text-text prose-p:my-1 prose-a:text-mauve prose-a:underline-offset-4 prose-table:block prose-table:overflow-x-auto prose-pre:max-w-full prose-pre:overflow-x-auto prose-pre:[overflow-wrap:normal] [&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0 [&_.task-list-item]:pl-0 [&_.task-list-item>input]:mr-2">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        skipHtml
      >
        {body}
      </ReactMarkdown>
    </div>
  );
}

function LinkBody({ url }: { url: string }) {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // keep the raw text
  }
  return (
    <div className="grid grid-cols-[48px_minmax(0,1fr)] items-center gap-3">
      <span className="grid size-12 place-items-center rounded-[10px] bg-mauve/14 text-mauve">
        <Link2 className="size-5" />
      </span>
      <div className="grid min-w-0 gap-0.5">
        <span className="font-semibold [overflow-wrap:anywhere]">{host}</span>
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
  const [signed, setSigned] = useState<{
    url: string;
    expiresAt: number;
  } | null>(preview ? { url: preview, expiresAt: Infinity } : null);
  const [failed, setFailed] = useState(false);
  const url = signed?.url ?? null;
  useEffect(() => {
    if (preview) return;
    let live = true;
    getItemSignedUrl(boxId, item.id).then(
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
            className="size-16 rounded-[10px] bg-chip object-cover"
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

/** One item in a box: its content, when it was added, and copy and download. New items spring in with a fading ring. */
export function ItemCard({
  item,
  boxId,
  preview,
  fresh,
  now,
}: {
  item: BoxItem;
  /** The real box the item lives in. The demo has none, so it shows notes only. */
  boxId?: string;
  /** A local object URL for an image this device just uploaded. */
  preview?: string;
  fresh: boolean;
  now: number;
}) {
  const link = item.kind === "text" ? asLink(item.body) : null;
  return (
    <motion.li
      layout="position"
      initial={fresh ? { opacity: 0, y: -12, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.2 } }}
      transition={spring}
      className="relative grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 rounded-[14px] bg-surface px-3.5 pt-3 pb-2.5 shadow-[inset_0_0_0_1px_var(--line)]"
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
      {link ? (
        <LinkBody url={link} />
      ) : item.kind === "text" ? (
        <NoteBody body={item.body ?? ""} />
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
      </div>
    </motion.li>
  );
}
