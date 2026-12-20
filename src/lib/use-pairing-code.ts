import { useCallback, useEffect, useRef, useState } from "react";
import { useNow } from "@/lib/box-helpers";
import { formatCode } from "@/lib/use-open-code";

export type Code = { code: string; expiresAt: number };

/**
 * The box's pairing code and its countdown. Asks for the code on mount, and for a new one, which retires the old,
 * when `load(true)` is called or `fresh` changes.
 */
export function usePairingCode(
  /** With force, the Worker replaces a live code instead of returning it again. */
  requestCode: (force: boolean) => Promise<Code>,
  /** Changes when the page's menu asks for a new code. */
  fresh = 0,
) {
  const [code, setCode] = useState<Code | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const now = useNow(1000);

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
  return { code, error, busy, left, shown, load };
}
