import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check } from "lucide-react";
import { useSfx } from "@/components/motion/useSfx";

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
    if (done || !window.BarcodeDetector) return;
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const detector = new window.BarcodeDetector({ formats: ["qr_code"] });

    const tick = async () => {
      if (stopped) return;
      const el = video.current;
      if (el && el.readyState >= 2) {
        // Some Chrome builds have BarcodeDetector but never answer, so a read that takes over 3 seconds ends the scan.
        let slow = 0;
        const timeout = new Promise<"slow">((resolve) => {
          slow = window.setTimeout(() => resolve("slow"), 3000);
        });
        try {
          const result = await Promise.race([detector.detect(el), timeout]);
          if (result === "slow") {
            if (!stopped)
              setError(
                "This browser can't read QR codes here. Type the code instead.",
              );
            return;
          }
          const [hit] = result;
          if (hit && !stopped && (await onScanRef.current(hit.rawValue)))
            return;
        } catch {
          // A frame that can't be read; try the next one.
        } finally {
          window.clearTimeout(slow);
        }
      }
      // A few reads a second is plenty and keeps phones cool.
      frame = window.setTimeout(tick, 200);
    };

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => {});
        }
        void tick();
      })
      .catch((e: unknown) => {
        if (stopped) return;
        setError(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "Box can't use the camera. Allow camera access in your browser, or type the code instead."
            : "No camera is available. Type the code instead.",
        );
      });

    return () => {
      stopped = true;
      window.clearTimeout(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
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
