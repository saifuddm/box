import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useAnimate, useDragControls, useMotionValue, useSpring, useTransform } from "motion/react";
import { LottieSvg as Lottie } from "lottie-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import boxSvg from "../box.svg?raw";
import floatLight from "../lottie/float-light.json";
import floatDark from "../lottie/float-dark.json";
import dropLight from "../lottie/drop-light.json";
import dropDark from "../lottie/drop-dark.json";
import expiredLight from "../lottie/expired-light.json";
import expiredDark from "../lottie/expired-dark.json";
import loadingLight from "../lottie/loading-light.json";
import loadingDark from "../lottie/loading-dark.json";
import addedLight from "../lottie/added-light.json";
import addedDark from "../lottie/added-dark.json";

export type Theme = "light" | "dark";
export const BOX_PATH = boxSvg.match(/ d="([^"]+)"/)![1];
export const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const spring = { type: "spring", bounce: 0.25, duration: 0.45 } as const;

const ICONS: Record<string, ReactNode> = {
  copy: <><rect width="14" height="14" x="8" y="8" rx="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  x: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
  plus: <><path d="M5 12h14" /><path d="M12 5v14" /></>,
  phone: <><rect width="14" height="20" x="5" y="2" rx="2" /><path d="M12 18h.01" /></>,
  moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  file: <><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /></>,
  note: <><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h10" /></>,
  link: <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>,
  image: <><rect width="18" height="18" x="3" y="3" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" /></>,
  grip: <>{[5, 12, 19].flatMap((y) => [9, 15].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1" />))}</>,
  trash: <><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></>,
  sound: <><path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5Z" /><path d="M16 9a5 5 0 0 1 0 6" /><path d="M19.4 18.4a9 9 0 0 0 0-12.8" /></>,
  mute: <><path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5Z" /><path d="m22 9-6 6" /><path d="m16 9 6 6" /></>,
  search: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
  paste: <><rect width="8" height="4" x="8" y="2" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  download: <><path d="M12 15V3" /><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /></>,
  lock: <><rect width="18" height="11" x="3" y="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>,
  back: <path d="m15 18-6-6 6-6" />,
  arrow: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
  scan: <><path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" /></>,
  more: <><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /><circle cx="5" cy="12" r="1" /></>,
  eye: <><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>,
  user: <><circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" /></>,
  hour: <><path d="M5 22h14" /><path d="M5 2h14" /><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" /><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" /></>,
  menu: <><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h16" /></>,
};
export const Icon = ({ n, size = 16 }: { n: string; size?: number }) => (
  <svg className="i" viewBox="0 0 24 24" style={{ width: size, height: size, fill: n === "grip" ? "currentColor" : undefined }}>{ICONS[n]}</svg>
);
export const BoxIcon = ({ size = 24 }: { size?: number }) => (
  <svg viewBox="0 0 1024 1024" style={{ width: size, height: size }}><path d={BOX_PATH} fillRule="evenodd" /></svg>
);

const CLIPS = {
  float: { light: floatLight, dark: floatDark },
  drop: { light: dropLight, dark: dropDark },
  expired: { light: expiredLight, dark: expiredDark },
  loading: { light: loadingLight, dark: loadingDark },
  added: { light: addedLight, dark: addedDark },
};

/** idle: floats. over: lid open, waiting for a drop. drop: catches an item. added: lid becomes a check.
 *  nervous: the last hour, tentacles wiggle fast. wilt: expired. */
export type Mood = "idle" | "over" | "drop" | "added" | "nervous" | "wilt";
const MOOD: Record<Mood, { clip: keyof typeof CLIPS; loop: boolean; segment?: [number, number] }> = {
  idle: { clip: "float", loop: true },
  over: { clip: "drop", loop: false, segment: [0, 16] },
  drop: { clip: "drop", loop: false },
  added: { clip: "added", loop: false },
  nervous: { clip: "loading", loop: true },
  wilt: { clip: "expired", loop: false },
};

/** Box's mascot. Lottie plays the mood; Motion springs lean it toward the pointer and squish it when poked. */
export function Mascot({ mood, theme, size = 96, onDone, onPoke, follow = true }: {
  mood: Mood; theme: Theme; size?: number; onDone?: () => void; onPoke?: () => void; follow?: boolean;
}) {
  const [scope, animateScope] = useAnimate<HTMLDivElement>();
  const rotate = useSpring(0, { stiffness: 140, damping: 14 });
  const x = useSpring(0, { stiffness: 140, damping: 16 });
  const y = useSpring(0, { stiffness: 140, damping: 16 });
  useEffect(() => {
    if (!follow || reduced()) return;
    const move = (e: PointerEvent) => {
      const r = scope.current?.getBoundingClientRect();
      if (!r) return;
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const near = Math.min(1, 500 / d); // leans more when the pointer is close
      rotate.set(Math.max(-12, Math.min(12, (dx / d) * 12 * near)));
      x.set((dx / d) * 8 * near);
      y.set((dy / d) * 6 * near);
    };
    const leave = () => { rotate.set(0); x.set(0); y.set(0); };
    window.addEventListener("pointermove", move);
    document.addEventListener("pointerleave", leave);
    return () => { window.removeEventListener("pointermove", move); document.removeEventListener("pointerleave", leave); };
  }, [follow, rotate, x, y, scope]);
  const m = MOOD[mood];
  const poke = () => {
    onPoke?.();
    animateScope(scope.current, { scaleY: [1, 0.78, 1.12, 0.96, 1], scaleX: [1, 1.14, 0.92, 1.02, 1] }, { duration: 0.55 });
  };
  return (
    <motion.div ref={scope} className="mascot" style={{ width: size, height: size, rotate, x, y, originY: 1 }}
      onClick={poke} role="button" aria-label="Box mascot" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && poke()}>
      <Lottie key={`${mood}-${theme}`} src={CLIPS[m.clip][theme]} loop={m.loop} autoplay={!reduced()} segment={m.segment}
        subscriptions={{ complete: () => onDone?.() }} />
    </motion.div>
  );
}

/* ---------------- Items ---------------- */
export type Item = {
  id: string; kind: "note" | "link" | "file" | "image";
  text: string; url?: string; size: number; preview?: string; added: number; fresh?: boolean;
};

// Example previews only. A real build would have the Worker read the page's title and image tags.
const UNFURL: [RegExp, { title: string; site: string; color: string; mark: string }][] = [
  [/maps\.app\.goo\.gl|google\.com\/maps/, { title: "Farmers Market at Evergreen Brick Works", site: "Google Maps", color: "#40a02b", mark: "M" }],
  [/youtu\.?be/, { title: "Taco night playlist", site: "YouTube", color: "#d20f39", mark: "▶" }],
  [/github\.com/, { title: "saifuddm/box: short-lived boxes between devices", site: "GitHub", color: "#4c4f69", mark: "G" }],
];
export const unfurl = (url: string) => {
  const hit = UNFURL.find(([re]) => re.test(url));
  if (hit) return hit[1];
  let host = url;
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* keep raw */ }
  return { title: host, site: "Link", color: "#8839ef", mark: host[0]?.toUpperCase() ?? "?" };
};

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 10 ? "just now" : s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
};

function CopyBtn({ text, onCopied }: { text: string; onCopied: () => void }) {
  const [done, setDone] = useState(false);
  const t = useRef(0);
  return (
    <button className="ib" aria-label="Copy" onClick={() => {
      navigator.clipboard?.writeText(text).catch(() => {});
      setDone(true); onCopied();
      clearTimeout(t.current); t.current = window.setTimeout(() => setDone(false), 1400);
    }}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={done ? "y" : "n"} style={{ display: "grid", color: done ? "var(--green)" : undefined }}
          initial={{ scale: 0.4, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ duration: 0.18 }}>
          <Icon n={done ? "check" : "copy"} />
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/** One item: dnd-kit sorts it by its grip; Motion swipes its body left to delete. */
export function ItemRow({ item, now, onDelete, onCopied, onToggle, onToast }: {
  item: Item; now: number; onDelete: () => void; onCopied: () => void; onToggle?: (line: number) => void; onToast?: (t: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const controls = useDragControls();
  const x = useMotionValue(0);
  const reveal = useTransform(x, [-120, -16], [1, 0]);
  const labelScale = useTransform(x, [-140, -60], [1.1, 0.8]);
  const remove = () => { animate(x, -600, { duration: 0.2 }).then(onDelete); };
  const u = item.kind === "link" ? unfurl(item.url!) : null;
  return (
    <motion.div ref={setNodeRef} className={isDragging ? "dragging" : ""}
      style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 5 : 0, position: "relative" }}
      initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0, transition: { duration: 0.2 } }}
      transition={spring}>
      <div style={{ paddingBottom: 10 }}>
        <div className="slot">
          <motion.div className="under" style={{ opacity: reveal }}><motion.span style={{ scale: labelScale, display: "inline-flex", gap: 6 }}><Icon n="trash" /> Delete</motion.span></motion.div>
          <motion.div className="item" style={{ x }} drag="x" dragControls={controls} dragListener={false}
            dragConstraints={{ left: -220, right: 0 }} dragElastic={{ left: 0.2, right: 0.05 }}
            onDragEnd={(_, info) => {
              if (info.offset.x < -110 || info.velocity.x < -700) remove();
              else animate(x, 0, { type: "spring", bounce: 0.35, duration: 0.4 });
            }}>
            {item.fresh && (
              <motion.span initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: 0.6, duration: 1.2 }}
                style={{ position: "absolute", inset: 0, borderRadius: 14, boxShadow: "inset 0 0 0 2px var(--mauve)", pointerEvents: "none" }} />
            )}
            <button ref={setActivatorNodeRef} className="grip" aria-label="Reorder" {...attributes} {...listeners}><Icon n="grip" /></button>
            <div className="body" onPointerDown={(e) => { if ((e.target as HTMLElement).closest("button,a")) return; controls.start(e); }}>
              {u ? (
                <div className="unfurl">
                  <div className="thumb" style={{ background: u.color }}>{u.mark}</div>
                  <div style={{ minWidth: 0, display: "grid", gap: 2 }}>
                    <span className="muted">{u.site}</span>
                    <span style={{ fontWeight: 600 }}>{u.title}</span>
                    <button className="link" style={{ border: 0, background: "none", padding: 0, textAlign: "left", cursor: "pointer", font: "inherit", fontSize: 13 }}
                      onClick={() => onToast?.(`Would open ${new URL(item.url!).hostname} in a new tab`)}>{item.url}</button>
                  </div>
                </div>
              ) : item.kind === "image" ? (
                <div className="unfurl">
                  <img src={item.preview} alt="" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10 }} draggable={false} />
                  <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{item.text}</div><span className="muted">{fmtBytes(item.size)}</span></div>
                </div>
              ) : item.kind === "file" ? (
                <div className="row" style={{ flexWrap: "nowrap" }}><Icon n="file" size={20} /><div style={{ minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{item.text}</div><span className="muted">{fmtBytes(item.size)}</span></div></div>
              ) : (
                <NoteBody text={item.text} onToggle={onToggle} />
              )}
              <div className="meta">
                <span>Added {ago(item.added, now)}</span><span className="sp" />
                {(item.kind === "file" || item.kind === "image") && (
                  <button className="ib" aria-label="Download" onClick={() => onToast?.(`Downloading ${item.text} (mock)`)}><Icon n="download" /></button>
                )}
                <CopyBtn text={item.url ?? item.text} onCopied={onCopied} />
                <button className="ib" aria-label="Delete item" onClick={remove}><Icon n="x" /></button>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}

/** Notes: "- [ ]" and "- [x]" lines become tappable checkboxes; the tick draws in and a line sweeps through. */
function NoteBody({ text, onToggle }: { text: string; onToggle?: (line: number) => void }) {
  const lines = text.split("\n");
  return (
    <div style={{ display: "grid", gap: 2, overflowWrap: "anywhere" }}>
      {lines.map((l, i) => {
        const m = l.match(/^- \[( |x)\] (.*)$/);
        if (!m) return <div key={i} style={{ fontWeight: i === 0 && lines.length > 1 ? 600 : 400, whiteSpace: "pre-wrap" }}>{l || "\u00a0"}</div>;
        const on = m[1] === "x";
        return (
          <button key={i} className="ck" onClick={() => onToggle?.(i)} aria-pressed={on}>
            <motion.span className="bx" animate={{ backgroundColor: on ? "var(--mauve)" : "rgba(0,0,0,0)", scale: on ? [1, 1.15, 1] : 1 }} transition={{ duration: 0.25 }}
              style={{ boxShadow: on ? "none" : "inset 0 0 0 1.5px var(--line2)" }}>
              <svg viewBox="0 0 24 24"><motion.path d="M20 6 9 17l-5-5" initial={false} animate={{ pathLength: on ? 1 : 0 }} transition={{ duration: 0.22, delay: on ? 0.05 : 0 }} /></svg>
            </motion.span>
            <span className="tx" style={{ color: on ? "var(--sub)" : undefined }}>
              {m[2]}
              <motion.i initial={false} animate={{ scaleX: on ? 1 : 0 }} transition={{ duration: 0.25, delay: on ? 0.08 : 0 }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
