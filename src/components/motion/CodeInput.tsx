import { useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useAnimate,
  useReducedMotion,
} from "motion/react";
import { cn } from "@/lib/utils";
import { useSfx } from "./useSfx";

const CELLS = [0, 1, 2, -1, 3, 4, 5]; // -1 is the dash between the halves
const normalize = (value: string) =>
  value.toUpperCase().replace(/[^A-Z0-9]/g, "");
const SIZES = {
  md: "h-12 w-[38px] text-xl",
  // Narrower under 380 px, so all six cells fit a 320 px phone.
  lg: "h-[50px] w-[34px] text-[22px] min-[380px]:h-[58px] min-[380px]:w-[46px] min-[380px]:text-[26px]",
};

/** Six code cells over one real input: cells spring as they fill, shake on a bad code, and turn green on a good one.
 *  `onDone` gets the six characters and resolves to "ok" or the message to show. */
export function CodeInput({
  onDone,
  autoFocus,
  size = "md",
}: {
  onDone: (code: string) => Promise<"ok" | string> | "ok" | string;
  autoFocus?: boolean;
  size?: "md" | "lg";
}) {
  const [raw, setRaw] = useState("");
  const [state, setState] = useState<"" | "busy" | "ok" | "bad">("");
  const [msg, setMsg] = useState("");
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { sfx, buzz } = useSfx();
  const reduce = useReducedMotion();

  const submit = async (code: string) => {
    setState("busy");
    const result = await onDone(code);
    if (result === "ok") {
      setState("ok");
      setMsg("");
      sfx("chime");
      buzz(15);
    } else {
      setState("bad");
      setMsg(result);
      if (!reduce)
        void animate(
          scope.current,
          { x: [0, -10, 10, -7, 5, 0] },
          { duration: 0.4 },
        );
      buzz(40);
    }
  };

  const change = (v: string) => {
    if (v === raw || state === "busy" || state === "ok") return; // only a new code is worth an attempt
    if (v.length > raw.length) sfx("tick");
    setRaw(v);
    setState("");
    setMsg("");
    if (v.length === 6) void submit(v);
  };

  const ring =
    state === "ok"
      ? "var(--green)"
      : state === "bad"
        ? "var(--red)"
        : "var(--mauve)";

  return (
    <div className="grid gap-2">
      <div
        ref={scope}
        className={cn(
          "relative flex w-fit items-center gap-1.5 rounded-xl outline-offset-4 outline-mauve",
          // With every cell filled there is no next cell to ring, so outline the whole code instead.
          focused && raw.length === 6 && "outline-2",
        )}
        onClick={() => input.current?.focus()}
      >
        {CELLS.map((k) =>
          k < 0 ? (
            <span key="dash" className="text-sub">
              –
            </span>
          ) : (
            <motion.div
              key={`${k}-${raw[k] ?? ""}`}
              className={cn(
                "grid place-items-center rounded-[9px] bg-surface font-mono font-semibold",
                SIZES[size],
              )}
              initial={raw[k] ? { scale: 0.8 } : false}
              animate={{ scale: 1 }}
              transition={{ type: "spring", bounce: 0.5, duration: 0.3 }}
              style={{
                boxShadow:
                  raw[k] || (focused && k === raw.length)
                    ? `0 0 0 2px ${ring}`
                    : "inset 0 0 0 1px var(--line2)",
              }}
            >
              {raw[k] ?? ""}
            </motion.div>
          ),
        )}
        <input
          ref={input}
          autoFocus={autoFocus}
          value={raw}
          readOnly={state === "busy" || state === "ok"}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          spellCheck={false}
          aria-label="6-character pairing code"
          aria-invalid={state === "bad"}
          aria-describedby={msg ? "code-input-msg" : undefined}
          className="absolute inset-0 w-full cursor-text opacity-0"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onPaste={(e) => {
            // A pasted code replaces what's there, even when every cell is already filled.
            const pasted = normalize(e.clipboardData.getData("text"));
            if (pasted.length < 6) return;
            e.preventDefault();
            change(pasted.slice(0, 6));
          }}
          onChange={(e) => change(normalize(e.target.value).slice(0, 6))}
        />
      </div>
      <AnimatePresence mode="wait">
        {msg && (
          <motion.div
            key={msg}
            id="code-input-msg"
            role="alert"
            className="max-w-[40ch] text-[13px] text-red"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {msg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
