import { useEffect, useState } from "react";
import { motion, useAnimate, useReducedMotion, useSpring } from "motion/react";
import { LottieSvg } from "lottie-react";
import { useTheme } from "@/components/ThemeProvider";
import { BoxIcon } from "@/components/BoxIcon";
import floatLight from "@/assets/lottie/float-light.json?url";
import floatDark from "@/assets/lottie/float-dark.json?url";
import dropLight from "@/assets/lottie/drop-light.json?url";
import dropDark from "@/assets/lottie/drop-dark.json?url";
import addedLight from "@/assets/lottie/added-light.json?url";
import addedDark from "@/assets/lottie/added-dark.json?url";
import expiredLight from "@/assets/lottie/expired-light.json?url";
import expiredDark from "@/assets/lottie/expired-dark.json?url";
import loadingLight from "@/assets/lottie/loading-light.json?url";
import loadingDark from "@/assets/lottie/loading-dark.json?url";

// Clips ship as separate files, so a page downloads only the moods it shows.
const CLIPS = {
  float: { light: floatLight, dark: floatDark },
  drop: { light: dropLight, dark: dropDark },
  added: { light: addedLight, dark: addedDark },
  expired: { light: expiredLight, dark: expiredDark },
  loading: { light: loadingLight, dark: loadingDark },
};

/** idle: floats. over: lid open, waiting for a drop. drop: catches an item. added: lid becomes a check.
 *  nervous: tentacles wiggle fast. wilt: expired. */
export type Mood = "idle" | "over" | "drop" | "added" | "nervous" | "wilt";
const MOOD: Record<
  Mood,
  { clip: keyof typeof CLIPS; loop: boolean; segment?: [number, number] }
> = {
  idle: { clip: "float", loop: true },
  over: { clip: "drop", loop: false, segment: [0, 16] },
  drop: { clip: "drop", loop: false },
  added: { clip: "added", loop: false },
  nervous: { clip: "loading", loop: true },
  wilt: { clip: "expired", loop: false },
};

const clipCache = new Map<string, Promise<object>>();
function loadClip(url: string): Promise<object> {
  let clip = clipCache.get(url);
  if (!clip) {
    clip = fetch(url).then((r) => r.json());
    clipCache.set(url, clip);
  }
  return clip;
}

export interface MascotProps {
  mood: Mood;
  size?: number;
  /** Moods to fetch ahead of time, such as the one a click will switch to. */
  preload?: Mood[];
  /** Called when a clip that doesn't loop finishes. */
  onDone?: () => void;
  /** Makes the mascot a button that squishes when clicked or poked. */
  onPoke?: () => void;
  /** Lean toward the pointer. */
  follow?: boolean;
}

/** Box's mascot. Lottie plays the mood; Motion springs lean it toward the pointer and squish it when poked.
 *  Load it with React.lazy so lottie-web stays out of the first bundle. */
export default function Mascot({
  mood,
  size = 96,
  preload = [],
  onDone,
  onPoke,
  follow = true,
}: MascotProps) {
  const { resolvedTheme: theme } = useTheme();
  const reduce = useReducedMotion();
  const [scope, animateScope] = useAnimate<HTMLDivElement>();
  const rotate = useSpring(0, { stiffness: 140, damping: 14 });
  const x = useSpring(0, { stiffness: 140, damping: 16 });
  const y = useSpring(0, { stiffness: 140, damping: 16 });
  const url = CLIPS[MOOD[mood].clip][theme];
  // Keep showing the previous clip until the next one has loaded.
  // A clip that can't load shows the still icon instead of an empty space.
  const [failed, setFailed] = useState(false);
  const [clip, setClip] = useState<{
    url: string;
    mood: Mood;
    data: object;
  } | null>(null);

  useEffect(() => {
    let live = true;
    loadClip(url).then(
      (data) => live && setClip({ url, mood, data }),
      () => {
        clipCache.delete(url);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [url, mood]);

  const preloadKey = preload.join();
  useEffect(() => {
    for (const m of preloadKey.split(",").filter(Boolean)) {
      void loadClip(CLIPS[MOOD[m as Mood].clip][theme]).catch(() => {});
    }
  }, [preloadKey, theme]);

  useEffect(() => {
    if (!follow || reduce) return;
    const move = (e: PointerEvent) => {
      const r = scope.current?.getBoundingClientRect();
      if (!r) return;
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const near = Math.min(1, 500 / d); // leans more when the pointer is close
      rotate.set(Math.max(-12, Math.min(12, (dx / d) * 12 * near)));
      x.set((dx / d) * 8 * near);
      y.set((dy / d) * 6 * near);
    };
    const leave = () => {
      rotate.set(0);
      x.set(0);
      y.set(0);
    };
    window.addEventListener("pointermove", move);
    document.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", leave);
    };
  }, [follow, reduce, rotate, x, y, scope]);

  const poke = () => {
    onPoke?.();
    if (reduce) return;
    animateScope(
      scope.current,
      { scaleY: [1, 0.78, 1.12, 0.96, 1], scaleX: [1, 1.14, 0.92, 1.02, 1] },
      { duration: 0.55 },
    );
  };

  const playing = clip && MOOD[clip.mood];
  const interactive = Boolean(onPoke);
  return (
    <motion.div
      ref={scope}
      className="flex-none touch-none rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mauve"
      style={{
        width: size,
        height: size,
        rotate,
        x,
        y,
        originY: 1,
        cursor: interactive ? "pointer" : undefined,
      }}
      {...(interactive
        ? {
            role: "button",
            tabIndex: 0,
            "aria-label": "Poke the Boxjelly mascot",
            onClick: poke,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                poke();
              }
            },
          }
        : { "aria-hidden": true })}
    >
      {!clip && failed && (
        <div className="grid size-full place-items-center text-mauve">
          <BoxIcon size={Math.round(size * 0.8)} />
        </div>
      )}
      {clip && playing && (
        <LottieSvg
          key={clip.url}
          src={clip.data}
          loop={playing.loop}
          autoplay={!reduce}
          segment={playing.segment}
          subscriptions={{ complete: () => onDone?.() }}
        />
      )}
    </motion.div>
  );
}
