import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { X } from "lucide-react";
import { Rolling } from "@/components/motion/NumberChip";
import { useSfx } from "@/components/motion/useSfx";
import { useNow } from "@/lib/box-helpers";
import { formatCode } from "@/lib/use-open-code";

const spring = { type: "spring", bounce: 0.25, duration: 0.45 } as const;

type Code = { code: string; expiresAt: number };

/**
 * A QR code of the box link next to a pairing code and its countdown. Asks for the code when it first shows, and
 * for a new one, which retires the old, when someone presses New code or `fresh` changes.
 */
export function HandoffCard({
  url,
  requestCode,
  fresh = 0,
  onClose,
}: {
  url: string;
  /** With force, the Worker replaces a live code instead of returning it again. */
  requestCode: (force: boolean) => Promise<Code>;
  /** Changes when the page's menu asks for a new code. */
  fresh?: number;
  /** Shown as a close button on phones, where the card opens from a button. */
  onClose?: () => void;
}) {
  const [code, setCode] = useState<Code | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const now = useNow(1000);
  const reduce = useReducedMotion();

  const { sfx } = useSfx();

  // Only the latest request's answer shows, so a slow first request can't replace a newer code.
  const latest = useRef(0);
  const load = useCallback(
    (force: boolean) => {
      const n = ++latest.current;
      setBusy(true);
      setError(null);
      requestCode(force)
        .then(
          (c) => n === latest.current && setCode(c),
          (e: unknown) =>
            n === latest.current &&
            setError(
              e instanceof Error ? e.message : "Couldn't get a pairing code.",
            ),
        )
        .finally(() => n === latest.current && setBusy(false));
    },
    [requestCode],
  );

  const shownFresh = useRef(fresh);
  useEffect(() => {
    const force = fresh !== shownFresh.current;
    shownFresh.current = fresh;
    load(force);
  }, [fresh, load]);

  const left = code ? Math.max(0, code.expiresAt - now) : 0;
  const shown = code && left > 0 ? formatCode(code.code) : "···-···";
  const host = window.location.host;

  return (
    <section className="panel" aria-labelledby="handoff-title">
      <div className="flex items-center justify-between">
        <h2 id="handoff-title" className="m-0 text-[15px] font-semibold">
          Open on another device
        </h2>
        {onClose && (
          <button
            type="button"
            className="ib"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="flex items-center gap-3.5">
        <motion.div
          initial={reduce ? false : { clipPath: "inset(0 0 100% 0)" }}
          animate={{ clipPath: "inset(0 0 0% 0)" }}
          transition={{ delay: 0.1, duration: 0.5, ease: "easeOut" }}
          className="flex-none rounded-lg bg-white p-1.5 leading-[0] shadow-[0_0_0_1px_var(--line)]"
        >
          <QRCodeSVG
            value={url}
            size={96}
            fgColor="#4c4f69"
            title={`QR code for ${url}`}
          />
        </motion.div>
        <div className="grid min-w-0 gap-0.5">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={shown}
              className="flex overflow-hidden font-mono text-2xl leading-[30px] font-semibold tracking-[1px]"
              aria-label={
                code && left > 0 ? `Pairing code ${shown}` : undefined
              }
              initial="hidden"
              animate="shown"
              exit={{ opacity: 0, y: -10 }}
              variants={{ shown: { transition: { staggerChildren: 0.04 } } }}
            >
              {shown.split("").map((ch, k) => (
                <motion.span
                  key={k}
                  aria-hidden
                  variants={{
                    hidden: { y: "100%", opacity: 0 },
                    shown: { y: 0, opacity: 1 },
                  }}
                  transition={spring}
                >
                  {ch}
                </motion.span>
              ))}
            </motion.div>
          </AnimatePresence>
          <span className="muted" aria-live="polite">
            {error ? (
              <span className="text-red">{error}</span>
            ) : busy && !code ? (
              "Getting a code…"
            ) : left > 0 ? (
              <>
                Expires in <Rolling value={Math.floor(left / 60e3)} />:
                <Rolling
                  fast
                  value={Math.floor((left % 60e3) / 1000)}
                  format={{ minimumIntegerDigits: 2 }}
                />
              </>
            ) : (
              "Code expired"
            )}
          </span>
          <button
            type="button"
            className="btn sm mt-1 justify-self-start"
            disabled={busy}
            onClick={() => {
              sfx("tick");
              load(true);
            }}
          >
            New code
          </button>
        </div>
      </div>
      <div className="muted">
        Scan with a phone camera, or enter the code at {host}/open
      </div>
    </section>
  );
}
