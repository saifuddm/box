import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check } from "lucide-react";
import { useSfx } from "@/components/motion/useSfx";
import type { BarcodeDetectorLike } from "@/lib/qr-scan";

const corners = [
  "top-4 left-4 border-r-0 border-b-0 rounded-tl-[10px]",
  "top-4 right-4 border-l-0 border-b-0 rounded-tr-[10px]",
  "bottom-4 left-4 border-r-0 border-t-0 rounded-bl-[10px]",
  "bottom-4 right-4 border-l-0 border-t-0 rounded-br-[10px]",
];

/** The back camera in a viewfinder. It hands each QR code it reads to `onScan`, and keeps looking until `onScan` resolves to true. */
export function QrScanner({
  onScan,
  found,
}: {
  onScan: (text: string) => Promise<boolean> | boolean;
  /** Set once the scan opened something, to turn the corners green. */
  found: string | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const { sfx, buzz } = useSfx();
  const onScanRef = useRef(onScan);
  useLayoutEffect(() => {
    onScanRef.current = onScan;
  });
  const done = found !== null;

  useEffect(() => {
    if (done) return;
    let stream: MediaStream | null = null;
    let frame = 0;
    let slow = 0;
    let stopped = false;
    let failures = 0;

    // Every way the scan ends goes through here, so the camera light never stays on.
    const stop = (message?: string) => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(frame);
      window.clearTimeout(slow);
      stream?.getTracks().forEach((t) => t.stop());
      if (video.current) video.current.srcObject = null;
      if (message) setError(message);
    };
    const cantRead =
      "This browser can't read QR codes here. Type the code instead.";

    let detector: BarcodeDetectorLike | null = null;
    try {
      if (window.BarcodeDetector)
        detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    } catch {
      // Handled below, before the camera opens.
    }
    if (!detector) {
      const t = window.setTimeout(() => setError(cantRead));
      return () => window.clearTimeout(t);
    }
    const reader = detector;

    const tick = async () => {
      if (stopped) return;
      const el = video.current;
      if (el && el.readyState >= 2) {
        // Some Chrome builds have BarcodeDetector but never answer, so a read that takes over 3 seconds ends the scan.
        const timeout = new Promise<"slow">((resolve) => {
          slow = window.setTimeout(() => resolve("slow"), 3000);
        });
        try {
          const result = await Promise.race([reader.detect(el), timeout]);
          if (stopped) return;
          if (result === "slow") return stop(cantRead);
          failures = 0;
          const [hit] = result;
          if (hit && (await onScanRef.current(hit.rawValue))) return stop();
        } catch (e) {
          if (stopped) return;
          // One unreadable frame is normal. An unsupported detector, or ten failures in a row, isn't.
          failures++;
          if (
            (e instanceof DOMException && e.name === "NotSupportedError") ||
            failures >= 10
          )
            return stop(cantRead);
        } finally {
          window.clearTimeout(slow);
        }
      }
      if (stopped) return;
      // A few reads a second is plenty and keeps phones cool.
      frame = window.setTimeout(tick, 200);
    };

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      })
      .then(async (s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const el = video.current;
        if (!el) return stop();
        el.srcObject = s;
        try {
          await el.play();
        } catch {
          return stop("The camera didn't start. Type the code instead.");
        }
        void tick();
      })
      .catch((e: unknown) => {
        stop(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "Boxjelly can't use the camera. Allow camera access in your browser, or type the code instead."
            : "No camera is available. Type the code instead.",
        );
      });

    return () => stop();
  }, [done]);

  useEffect(() => {
    if (!done) return;
    sfx("chime");
    buzz(20);
  }, [done, sfx, buzz]);

  return (
    <div className="grid gap-3">
      <div className="relative grid h-[260px] place-items-center overflow-hidden rounded-[14px] bg-[radial-gradient(circle_at_40%_40%,#5b6078,#1e2030)]">
        <video
          ref={video}
          className="absolute inset-0 size-full object-cover"
          muted
          playsInline
          aria-label="Camera view"
        />
        {!done && !reduce && !error && (
          <motion.i
            aria-hidden
            className="absolute right-[14%] left-[14%] h-0.5 bg-[#a6da95] shadow-[0_0_12px_2px_rgb(166_218_149/0.7)]"
            animate={{ top: ["12%", "88%", "12%"] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          />
        )}
        {corners.map((c) => (
          <motion.i
            key={c}
            aria-hidden
            className={`absolute size-[34px] border-[3px] border-white ${c}`}
            animate={
              done
                ? { scale: 0.85, borderColor: "#40a02b" }
                : reduce
                  ? {}
                  : { scale: [1, 1.06, 1] }
            }
            transition={
              done
                ? { type: "spring", stiffness: 500, damping: 30 }
                : { duration: 1.4, repeat: Infinity }
            }
          />
        ))}
        <AnimatePresence>
          {done && (
            <motion.div
              className="absolute bottom-[18px] inline-flex items-center gap-1.5 rounded-full bg-[#40a02b] px-3 py-1.5 text-sm font-semibold text-white"
              initial={{ opacity: 0, scale: reduce ? 1 : 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
            >
              <Check className="size-[18px]" /> {found}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div
        className={error ? "err" : "muted"}
        role={error ? "alert" : undefined}
      >
        {error ?? "Point the camera at the QR code on the other device."}
      </div>
    </div>
  );
}
