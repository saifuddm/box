import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { Rolling } from "@/components/motion/NumberChip";
import { useSfx } from "@/components/motion/useSfx";
import { usePairingCode, type Code } from "@/lib/use-pairing-code";
import { getBoxMeta, type BoxItem } from "@/lib/api";
import { copyText, useNow } from "@/lib/box-helpers";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** "1 photo and 2 notes", for the line under the box name. */
function summarize(items: BoxItem[]): string {
  const count = (kind: BoxItem["kind"]) =>
    items.filter((i) => i.kind === kind).length;
  const parts = [
    count("image") && plural(count("image"), "photo", "photos"),
    count("file") && plural(count("file"), "file", "files"),
    count("text") && plural(count("text"), "note", "notes"),
  ].filter((p): p is string => Boolean(p));
  if (parts.length === 0) return "Empty";
  return parts.length === 1
    ? parts[0]
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/**
 * The first thing shown after sharing to Boxjelly: the QR code and pairing code at full size, and a line that turns
 * to "Opened on another device" once a device other than this one loads the box.
 */
export function HandoffScreen({
  boxId,
  name,
  url,
  items,
  expiresAt,
  openedBefore,
  requestCode,
  onDone,
}: {
  boxId: string;
  name: string;
  url: string;
  items: BoxItem[];
  expiresAt: number;
  /** When another device last opened the box before this screen showed, so only a new open counts. */
  openedBefore: number | null;
  requestCode: (force: boolean) => Promise<Code>;
  onDone: () => void;
}) {
  const { code, error, busy, left, shown, load } = usePairingCode(requestCode);
  const [opened, setOpened] = useState(false);
  const { sfx, buzz } = useSfx();
  const now = useNow(1000);
  const boxLeft = Math.max(0, expiresAt - now);

  // Ask every few seconds, and less often in the background, until another device opens the box.
  useEffect(() => {
    if (opened) return;
    let live = true;
    let timer = 0;
    const check = async () => {
      try {
        const meta = await getBoxMeta(boxId);
        if (!live) return;
        const at = meta.openedElsewhereAt;
        if (at !== null && (openedBefore === null || at > openedBefore)) {
          setOpened(true);
          sfx("chime");
          buzz(20);
          return;
        }
      } catch {
        // Try again on the next round.
      }
      if (live) timer = window.setTimeout(check, document.hidden ? 10e3 : 2500);
    };
    timer = window.setTimeout(check, 1500);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [boxId, openedBefore, opened, sfx, buzz]);

  // Keep the screen on while someone points a camera at it.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let live = true;
    navigator.wakeLock
      ?.request("screen")
      .then((l) => (live ? (lock = l) : void l.release()))
      .catch(() => {});
    return () => {
      live = false;
      void lock?.release().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  const hours = Math.floor(boxLeft / 3600e3);
  const minutes = Math.floor((boxLeft % 3600e3) / 60e3);

  return (
    <div className="mx-auto grid max-w-[440px] gap-5 px-5 pt-[max(20px,env(safe-area-inset-top))] pb-10">
      <div>
        <h1 className="m-0 font-mono text-[22px] leading-7 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]">
          {name}
        </h1>
        <div className="muted mt-1">
          {summarize(items)}, deletes itself in {hours} h {minutes} min
        </div>
      </div>

      <div className="justify-self-center rounded-2xl bg-white p-3 leading-[0] shadow-[0_0_0_1px_var(--line)]">
        <QRCodeSVG
          value={url}
          size={240}
          fgColor="#4c4f69"
          title={`QR code for ${url}`}
          className="h-auto w-[min(240px,62vw)]"
        />
      </div>

      <div className="grid justify-items-center gap-1 text-center">
        <div
          className="font-mono text-[44px] leading-[52px] font-semibold tracking-[3px]"
          aria-label={code && left > 0 ? `Pairing code ${shown}` : undefined}
        >
          {shown}
        </div>
        <div className="muted text-pretty" aria-live="polite">
          {error ? (
            <span className="text-red">{error}</span>
          ) : busy && !code ? (
            "Getting a code…"
          ) : left > 0 ? (
            <>
              Scan with a camera, or enter the code at {window.location.host}
              /open. It expires in <Rolling value={Math.floor(left / 60e3)} />:
              <Rolling
                fast
                value={Math.floor((left % 60e3) / 1000)}
                format={{ minimumIntegerDigits: 2 }}
              />
              .
            </>
          ) : (
            "The code expired. Get a new one, or scan the QR code."
          )}
        </div>
      </div>

      <div
        role="status"
        className={`flex min-h-6 items-center justify-center gap-2 text-sm ${opened ? "font-semibold text-green" : "text-sub"}`}
      >
        {opened ? (
          <>
            <CircleCheck className="size-4" /> Opened on another device
          </>
        ) : (
          <>
            <span className="size-1.5 animate-pulse rounded-full bg-current" />
            Waiting for another device
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            if (await copyText(url)) toast.success("Link copied");
            else toast.error("Couldn't copy the link.");
          }}
        >
          Copy link
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            sfx("tick");
            load(true);
          }}
        >
          New code
        </button>
        <button type="button" className="btn pri col-span-2" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
