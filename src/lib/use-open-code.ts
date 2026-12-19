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
  return "Couldn't reach Box. Check your connection and try again.";
}

/** Resolves a pairing code for CodeInput and opens its box once the cells have turned green. */
export function useOpenCode() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  // After the page is gone, a late answer or a pending redirect must not navigate.
  const alive = useRef(true);
  const timer = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);
  return useCallback(
    async (code: string): Promise<"ok" | string> => {
      try {
        const { boxId } = await resolvePairingCode({ code });
        if (!alive.current) return "ok";
        timer.current = window.setTimeout(
          () => navigate(`/${boxId}`),
          reduce ? 0 : 650,
        );
        return "ok";
      } catch (err) {
        return pairingErrorMessage(err, code);
      }
    },
    [navigate, reduce],
  );
}
