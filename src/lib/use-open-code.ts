import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { useReducedMotion } from "motion/react";
import { ApiError, resolvePairingCode } from "@/lib/api";

export const formatCode = (code: string) =>
  `${code.slice(0, 3)}-${code.slice(3)}`;

/** What to tell someone whose pairing code didn't open a box. */
export function pairingErrorMessage(err: unknown, code: string): string {
  if (err instanceof ApiError) {
    // The Worker answers 404 for both unknown and expired codes, so one message covers both.
    if (err.status === 404)
      return `No box uses ${formatCode(code)}, or the code has expired. Check it, or ask for a new one.`;
    if (err.status === 429)
      return "Too many tries. Wait 15 minutes, then try again.";
    if (err.status === 400) return "Enter all 6 characters of the code.";
  }
  return "Couldn't reach Boxjelly. Check your connection and try again.";
}

/** Resolves a pairing code for CodeInput and opens its box once the cells have turned green.
 *  `go` opens a path after the same pause, and `cancel` drops any lookup or redirect still pending. */
export function useOpenCode() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  // Bumped by `cancel` and on unmount, so a late answer or a pending redirect can tell it's stale.
  const generation = useRef(0);
  const timer = useRef(0);
  const cancel = useCallback(() => {
    generation.current++;
    window.clearTimeout(timer.current);
  }, []);
  useEffect(() => cancel, [cancel]);
  const go = useCallback(
    (path: string) => {
      const g = generation.current;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(
        () => g === generation.current && navigate(path),
        reduce ? 0 : 650,
      );
    },
    [navigate, reduce],
  );
  const openCode = useCallback(
    async (code: string): Promise<"ok" | string> => {
      const g = generation.current;
      try {
        const { boxId } = await resolvePairingCode({ code });
        if (g === generation.current) go(`/${boxId}`);
        return "ok";
      } catch (err) {
        return pairingErrorMessage(err, code);
      }
    },
    [go],
  );
  return { openCode, go, cancel };
}
