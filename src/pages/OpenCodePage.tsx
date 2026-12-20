import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ScanLine } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { CodeInput } from "@/components/motion/CodeInput";
import { QrScanner } from "@/components/QrScanner";
import { canScanQr, readScan } from "@/lib/qr-scan";
import { formatCode, useOpenCode } from "@/lib/use-open-code";

export default function OpenCodePage() {
  const navigate = useNavigate();
  const { openCode, go, cancel } = useOpenCode();
  const reduce = useReducedMotion();
  const canScan = canScanQr();
  const [params] = useSearchParams();
  const scanning = canScan && params.has("scan");
  const [found, setFound] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  // Each switch between typing and scanning starts a new session, so a lookup from the last one can't act.
  const session = useRef(0);
  // The camera reads the same code many times a second, so a value that failed once this session isn't tried again.
  const rejected = useRef(new Set<string>());
  const wantScan = useRef(scanning);

  const setScanning = (on: boolean) => {
    cancel();
    wantScan.current = on;
    session.current++;
    rejected.current.clear();
    setFound(null);
    setScanError(null);
    navigate({ search: on ? "?scan" : "" }, { replace: true });
  };

  const onScan = async (text: string) => {
    // A scanner still fading out after "Type a code instead" stops at once instead of looking anything up.
    if (!wantScan.current) return true;
    if (rejected.current.has(text)) return false;
    const s = session.current;
    const target = readScan(text, window.location.origin);
    if (!target) {
      rejected.current.add(text);
      setScanError(
        "That QR code isn't a Boxjelly link. Scan the code on a Boxjelly page.",
      );
      return false;
    }
    if ("path" in target) {
      setScanError(null);
      setFound("Found the box");
      go(target.path);
      return true;
    }
    const result = await openCode(target.code);
    if (s !== session.current) return true;
    if (result === "ok") {
      setScanError(null);
      setFound(`Found ${formatCode(target.code)}`);
      return true;
    }
    rejected.current.add(text);
    setScanError(result);
    return false;
  };

  const fade = {
    initial: { opacity: 0, y: reduce ? 0 : 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: reduce ? 0 : -8 },
  };

  return (
    <div className="mx-auto max-w-[1120px] px-4 pb-12 sm:px-7">
      <SiteHeader />
      <div className="mx-auto mt-12 grid max-w-[520px] gap-4">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-1 text-sm text-sub no-underline hover:text-text"
        >
          <ChevronLeft className="size-4" /> Home
        </Link>
        <h1 className="m-0 text-4xl leading-[42px] font-[650] tracking-[-0.02em] text-balance">
          Open a box
        </h1>
        <p className="m-0 max-w-[62ch] text-pretty text-sub">
          {canScan
            ? "Type the 6-character code shown on the other device, or scan its QR code."
            : "Type the 6-character code shown on the other device."}
        </p>
        <AnimatePresence mode="wait" initial={false}>
          {!scanning ? (
            <motion.div key="code" className="panel gap-4 p-4 sm:p-5" {...fade}>
              <CodeInput onDone={openCode} autoFocus size="lg" />
              {canScan && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setScanning(true)}
                >
                  <ScanLine className="size-4" /> Scan a QR code instead
                </button>
              )}
            </motion.div>
          ) : (
            <motion.div key="scan" className="panel gap-3 p-4" {...fade}>
              <QrScanner onScan={onScan} found={found} />
              {scanError && (
                <div role="alert" className="err">
                  {scanError}
                </div>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => setScanning(false)}
              >
                Type a code instead
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
