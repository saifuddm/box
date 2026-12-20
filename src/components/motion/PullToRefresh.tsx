import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { BoxIcon } from "@/components/BoxIcon";
import { useSfx } from "@/components/motion/useSfx";

/** How far the page has to move before letting go refreshes, and where it rests while it does. */
const TRIGGER = 72;
const REST = 56;
const MAX = 120;
/** Keeps the spinner up long enough to read as a refresh, even when the answer is instant. */
const MIN_SPIN_MS = 600;

/** Whether a touch starting here should scroll something other than the page, or belongs to a control. */
function ownsTouch(target: EventTarget | null) {
  for (
    let el = target instanceof Element ? target : null;
    el && el !== document.body;
    el = el.parentElement
  ) {
    if (el.scrollTop > 0) return true;
    if (el.matches('[role="dialog"], [role="alertdialog"], .grip, textarea'))
      return true;
  }
  return false;
}

/**
 * On touch screens, pulling down from the top of the page drags it down with growing resistance and turns the
 * Boxjelly mark above it. Letting go past the mark's full turn calls onRefresh, and the mark spins until it settles.
 */
export function PullToRefresh({
  onRefresh,
  children,
}: {
  onRefresh: () => Promise<void>;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const { sfx, buzz } = useSfx();
  const y = useMotionValue(0);
  const [refreshing, setRefreshing] = useState(false);
  const progress = useTransform(y, [0, TRIGGER], [0, 1], { clamp: true });
  const rotate = useTransform(y, [0, TRIGGER], [-180, 0]);
  const scale = useTransform(progress, [0, 1], [0.6, 1]);
  const iconY = useTransform(y, (v) => v / 2 - 20);

  // The latest values for the touch handlers, which are attached once.
  const live = useRef({ onRefresh, refreshing, sfx, buzz });
  useEffect(() => {
    live.current = { onRefresh, refreshing, sfx, buzz };
  });

  useEffect(() => {
    let startY = 0;
    let pulling = false;
    let armed = false;

    const onStart = (e: TouchEvent) => {
      pulling =
        e.touches.length === 1 &&
        !live.current.refreshing &&
        window.scrollY <= 0 &&
        !ownsTouch(e.target);
      startY = e.touches[0]?.clientY ?? 0;
      armed = false;
    };

    const onMove = (e: TouchEvent) => {
      if (!pulling) return;
      const dy = (e.touches[0]?.clientY ?? 0) - startY;
      if (dy <= 0 || window.scrollY > 0) {
        y.set(0);
        if (dy < 0) pulling = false;
        return;
      }
      // Keeps the browser from bouncing the page or starting its own pull-to-refresh.
      if (e.cancelable) e.preventDefault();
      // Each pixel pulled moves the page less the further it goes, approaching MAX.
      const moved = MAX * (1 - Math.exp(-dy / (MAX * 1.6)));
      y.set(moved);
      if (!armed && moved >= TRIGGER) {
        armed = true;
        live.current.buzz(8);
        live.current.sfx("tick");
      } else if (armed && moved < TRIGGER) {
        armed = false;
      }
    };

    const onEnd = () => {
      if (!pulling) return;
      pulling = false;
      if (!armed) {
        void animate(y, 0, { type: "spring", bounce: 0, duration: 0.35 });
        return;
      }
      armed = false;
      setRefreshing(true);
      void animate(y, REST, { type: "spring", bounce: 0.3, duration: 0.4 });
      const started = Date.now();
      void live.current
        .onRefresh()
        .catch(() => {})
        .then(
          () =>
            new Promise((r) =>
              setTimeout(r, Math.max(0, MIN_SPIN_MS - (Date.now() - started))),
            ),
        )
        .then(() => {
          setRefreshing(false);
          void animate(y, 0, { type: "spring", bounce: 0, duration: 0.4 });
        });
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [y]);

  return (
    <>
      <motion.div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 z-30 flex justify-center"
        style={{
          top: "env(safe-area-inset-top)",
          y: iconY,
          opacity: progress,
        }}
      >
        <motion.span
          className="grid size-10 place-items-center rounded-full border border-line2 bg-surface shadow-md"
          style={reduce ? undefined : { scale }}
        >
          <motion.span
            className="grid place-items-center"
            style={reduce ? undefined : { rotate }}
          >
            {/* While refreshing, the mark spins and wobbles like a jelly. */}
            <motion.span
              className="grid place-items-center"
              animate={
                refreshing && !reduce
                  ? {
                      rotate: [0, 360],
                      scaleX: [1, 1.12, 0.92, 1],
                      scaleY: [1, 0.88, 1.08, 1],
                    }
                  : { rotate: 0, scaleX: 1, scaleY: 1 }
              }
              transition={
                refreshing && !reduce
                  ? {
                      rotate: {
                        repeat: Infinity,
                        duration: 0.9,
                        ease: "linear",
                      },
                      scaleX: { repeat: Infinity, duration: 0.45 },
                      scaleY: { repeat: Infinity, duration: 0.45 },
                    }
                  : { duration: 0.2 }
              }
            >
              <BoxIcon size={22} />
            </motion.span>
          </motion.span>
        </motion.span>
      </motion.div>
      <span role="status" className="sr-only">
        {refreshing ? "Refreshing the box" : ""}
      </span>
      <motion.div style={{ y }}>{children}</motion.div>
    </>
  );
}
