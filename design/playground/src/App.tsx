import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, MotionConfig, motion, useAnimate } from "motion/react";
import { LottieSvg as Lottie, type LottieHandle } from "lottie-react";
import { QRCodeSVG } from "qrcode.react";
import boxSvg from "./box.svg?raw";
import floatLight from "./lottie/float-light.json";
import floatDark from "./lottie/float-dark.json";
import dropLight from "./lottie/drop-light.json";
import dropDark from "./lottie/drop-dark.json";
import expiredLight from "./lottie/expired-light.json";
import expiredDark from "./lottie/expired-dark.json";
import loadingLight from "./lottie/loading-light.json";
import loadingDark from "./lottie/loading-dark.json";
import addedLight from "./lottie/added-light.json";
import addedDark from "./lottie/added-dark.json";

type Theme = "light" | "dark";
const LOTTIE = {
  float: { light: floatLight, dark: floatDark },
  drop: { light: dropLight, dark: dropDark },
  expired: { light: expiredLight, dark: expiredDark },
  loading: { light: loadingLight, dark: loadingDark },
  added: { light: addedLight, dark: addedDark },
};
const BOX_PATH = boxSvg.match(/ d="([^"]+)"/)![1];
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const spring = { type: "spring", bounce: 0.25, duration: 0.45 } as const;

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
};
const Icon = ({ n }: { n: string }) => <svg className="i" viewBox="0 0 24 24">{ICONS[n]}</svg>;
const BoxIcon = ({ size = 24 }: { size?: number }) => (
  <svg viewBox="0 0 1024 1024" style={{ width: size, height: size }}><path d={BOX_PATH} fillRule="evenodd" /></svg>
);

function Cell({ name, how, children, controls }: { name: string; how: string; children: ReactNode; controls?: ReactNode }) {
  return (
    <div className="cell">
      {children}
      {controls && <div className="row">{controls}</div>}
      <div className="name">{name}</div>
      <div className="how">{how}</div>
    </div>
  );
}

/* ---------------- Lottie ---------------- */
function Mascot({ kind, theme, loop, size = 180 }: { kind: keyof typeof LOTTIE; theme: Theme; loop: boolean; size?: number }) {
  const ref = useRef<LottieHandle>(null);
  const [run, setRun] = useState(0);
  return (
    <Cell
      name={{ float: "Idle float", drop: "Item drops in", added: "Added (lid morphs to a check)", expired: "Box expired", loading: "Loading" }[kind]}
      how={{
        float: "Home hero and the empty box. A slow 3-second loop: the box bobs and each tentacle's outline morphs through a travelling wave, a beat behind its neighbour. It pauses when reduced motion is on.",
        drop: "Plays as something is added. The lid opens, an item falls in, the lid shuts, and a ripple runs down the tentacles and dies out. 1.5 seconds.",
        added: "Confirms a save, a copy, or a new box. The lid's outline morphs into a check mark and turns green while the body fades back, then morphs back into the lid. 2 seconds.",
        expired: "The expired and not-found pages. The box drifts up and fades while its wavy tentacles morph into thin, limp strands. Plays once, 2 seconds, and holds there.",
        loading: "Replaces the spinner while a box opens. A faster wave runs through the tentacles, in a 1-second loop.",
      }[kind]}
      controls={!loop && <button className="btn sm" onClick={() => { { ref.current?.stop(); ref.current?.play(); }; setRun(run + 1); }}>Replay</button>}
    >
      <div className="stage lstage">
        <div style={{ width: size, height: size }}>
          <Lottie key={theme} lottieRef={ref} src={LOTTIE[kind][theme]} loop={loop} autoplay={!reduced()} />
        </div>
      </div>
    </Cell>
  );
}

/* ---------------- Motion ---------------- */
const WORDS = ["note", "link", "photo", "file", "note"];
function Headline() {
  const [i, setI] = useState(0);
  const [run, setRun] = useState(0);
  useEffect(() => {
    setI(0);
    let k = 0;
    const t = setInterval(() => { k++; setI(k); if (k >= WORDS.length - 1) clearInterval(t); }, 1200);
    return () => clearInterval(t);
  }, [run]);
  return (
    <Cell name="Rotating headline" how="Home hero. The noun springs through what Box holds, then stops on “note” after one pass. The line resizes smoothly around each word."
      controls={<button className="btn sm" onClick={() => setRun(run + 1)}>Replay</button>}>
      <div className="stage">
        <div style={{ fontSize: 26, lineHeight: "32px", fontWeight: 650, letterSpacing: "-0.02em" }}>
          <LayoutGroup>
            <motion.span layout>Move a </motion.span>
            <motion.span layout className="word" transition={spring}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={i} initial={{ y: "100%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-100%", opacity: 0 }} transition={spring}>
                  {WORDS[i]}
                </motion.span>
              </AnimatePresence>
            </motion.span>
            <br />between your devices.
          </LayoutGroup>
        </div>
      </div>
    </Cell>
  );
}

function CodeEntry() {
  const [chars, setChars] = useState("");
  const [status, setStatus] = useState<"" | "ok" | "bad">("");
  const [scope, animate] = useAnimate();
  const run = useRef(0);
  const type = async (code: string, good: boolean) => {
    const me = ++run.current;
    setStatus("");
    for (let k = 1; k <= 6; k++) {
      if (me !== run.current) return;
      setChars(code.slice(0, k));
      await new Promise((r) => setTimeout(r, 130));
    }
    if (me !== run.current) return;
    setStatus(good ? "ok" : "bad");
    if (!good) animate(scope.current, { x: [0, -10, 10, -7, 5, 0] }, { duration: 0.4 });
  };
  const ring = status === "ok" ? "var(--green)" : status === "bad" ? "var(--red)" : "var(--mauve)";
  return (
    <Cell name="Code entry" how="Home and /open. Each cell springs as it fills. A valid code turns green before opening; a wrong one shakes, so the error is felt and not only read."
      controls={<><button className="btn sm" onClick={() => type("K7MQH3", true)}>Type a code</button><button className="btn sm" onClick={() => type("ZZ9X2Q", false)}>Wrong code</button></>}>
      <div className="stage">
        <div className="cells" ref={scope}>
          {[0, 1, 2, -1, 3, 4, 5].map((k) => k < 0 ? <span key="dash" className="muted">–</span> : (
            <motion.div key={`${k}-${chars[k] ?? ""}`} className="ccell"
              initial={chars[k] ? { scale: 0.8 } : false} animate={{ scale: 1 }} transition={{ type: "spring", bounce: 0.5, duration: 0.3 }}
              style={{ boxShadow: chars[k] ? `0 0 0 2px ${ring}` : undefined }}>{chars[k] ?? ""}</motion.div>
          ))}
        </div>
        <AnimatePresence mode="wait">
          {status && (
            <motion.div key={status} className="muted" style={{ color: ring }} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              {status === "ok" ? "Opening grocery-run…" : "That code has expired. Ask for a new one."}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Cell>
  );
}

type Item = { id: number; text: string; kind: "note" | "file" };
const NOTES = ["Bring the cooler", "Sam's address: 14 Elm St", "Basil, not parsley", "Gate code 4412"];
function ItemCard({ item, onDelete }: { item: Item; onDelete: () => void }) {
  return (
    <motion.div layout initial={{ opacity: 0, y: -10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }} transition={spring} className="card" style={{ position: "relative" }}>
      <motion.span initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: 0.5, duration: 1 }}
        style={{ position: "absolute", inset: 0, borderRadius: 12, boxShadow: "0 0 0 2px var(--mauve)", pointerEvents: "none" }} />
      <Icon n={item.kind} /><span style={{ flex: 1, minWidth: 0 }}>{item.text}</span>
      <button className="btn ic sm" style={{ width: 28, height: 28, border: 0, background: "transparent" }} aria-label="Delete item" onClick={onDelete}><Icon n="x" /></button>
    </motion.div>
  );
}
function useItems(initial: Item[]) {
  const [items, setItems] = useState(initial);
  const next = useRef(100);
  const add = (text: string, kind: Item["kind"] = "note") => setItems((l) => [{ id: next.current++, text, kind }, ...l].slice(0, 4));
  const remove = (id: number) => setItems((l) => l.filter((x) => x.id !== id));
  return { items, add, remove };
}
function NewItem() {
  const { items, add, remove } = useItems([{ id: 1, text: "Party plan: tacos, board games", kind: "note" }, { id: 2, text: "maps.app.goo.gl/farmers-market", kind: "note" }]);
  const n = useRef(0);
  return (
    <Cell name="New item arrives, item removed" how="Box page. Cards around a new item slide to make room, the item springs in, and a ring fades so you see what just arrived, even from another device. Removing an item closes the gap the same way."
      controls={<button className="btn sm" onClick={() => add(NOTES[n.current++ % NOTES.length])}>Add a note</button>}>
      <div className="stage top" style={{ gap: 8 }}>
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((it) => <ItemCard key={it.id} item={it} onDelete={() => remove(it.id)} />)}
        </AnimatePresence>
      </div>
    </Cell>
  );
}

function CopyButton() {
  const [copied, setCopied] = useState(false);
  const t = useRef<number>(0);
  return (
    <Cell name="Copy confirmation" how="Every copy button. The icon morphs into a check right where you clicked, then back after 1.5 seconds. The button width animates between the two labels.">
      <div className="stage" style={{ justifyItems: "start" }}>
        <div className="card" style={{ width: "100%" }}>Pick up <b>before 6pm</b></div>
        <motion.button layout className="btn" transition={spring}
          onClick={() => { setCopied(true); clearTimeout(t.current); t.current = window.setTimeout(() => setCopied(false), 1500); }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={copied ? "y" : "n"} style={{ display: "inline-flex", gap: 6, alignItems: "center", color: copied ? "var(--green)" : undefined }}
              initial={{ opacity: 0, scale: 0.6, filter: "blur(2px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.6 }} transition={{ duration: 0.18 }}>
              <Icon n={copied ? "check" : "copy"} />{copied ? "Copied" : "Copy"}
            </motion.span>
          </AnimatePresence>
        </motion.button>
      </div>
    </Cell>
  );
}

function Handoff() {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(600);
  useEffect(() => {
    if (!open) return;
    setLeft(600);
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [open]);
  const code = "7UC-QH3".split("");
  return (
    <Cell name="Handoff opens in place" how="Box page on a phone. The button grows into the QR card instead of opening a modal. The QR wipes in, the code's characters roll up one by one, and the countdown ticks. The QR here is real and scannable.">
      <div className="stage top">
        <LayoutGroup>
          <AnimatePresence mode="popLayout" initial={false}>
            {!open ? (
              <motion.button key="b" layoutId="handoff" className="btn pri" style={{ borderRadius: 10, height: 44 }} onClick={() => setOpen(true)} transition={spring}>
                <motion.span layout="position" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}><Icon n="phone" /> Open on another device</motion.span>
              </motion.button>
            ) : (
              <motion.div key="c" layoutId="handoff" className="handoff" style={{ borderRadius: 14 }} transition={spring}>
                <motion.div layout="position" className="row" style={{ justifyContent: "space-between" }}>
                  <span className="name">Open on another device</span>
                  <button className="btn ic sm" style={{ width: 28, height: 28 }} aria-label="Close" onClick={() => setOpen(false)}><Icon n="x" /></button>
                </motion.div>
                <motion.div layout="position" className="row" style={{ flexWrap: "nowrap", gap: 14 }}>
                  <motion.div initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} transition={{ delay: 0.2, duration: 0.5, ease: "easeOut" }}
                    style={{ background: "#fff", padding: 6, borderRadius: 8, boxShadow: "0 0 0 1px var(--line)", lineHeight: 0 }}>
                    <QRCodeSVG value="https://box.saifuddm.work/grocery-run" size={92} fgColor="#4c4f69" />
                  </motion.div>
                  <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
                    <motion.div className="code" initial="h" animate="s" variants={{ s: { transition: { staggerChildren: 0.05, delayChildren: 0.25 } } }}>
                      {code.map((ch, k) => (
                        <motion.span key={k} variants={{ h: { y: "100%", opacity: 0 }, s: { y: 0, opacity: 1 } }} transition={spring}>{ch}</motion.span>
                      ))}
                    </motion.div>
                    <span className="muted">Code expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </LayoutGroup>
      </div>
    </Cell>
  );
}

function DropToAdd({ theme }: { theme: Theme }) {
  const [phase, setPhase] = useState<"idle" | "over" | "dropping">("idle");
  const pending = useRef("photo.jpg · 2.1 MB");
  const lottie = useRef<LottieHandle>(null);
  const { items, add, remove } = useItems([{ id: 1, text: "Grocery run", kind: "note" }]);
  const drop = (name?: string) => {
    if (name) pending.current = name;
    setPhase("dropping");
    if (reduced()) { add(pending.current, "file"); setPhase("idle"); return; }
    lottie.current?.stop(); lottie.current?.play();
  };
  const simulate = () => { setPhase("over"); setTimeout(() => drop(), 900); };
  return (
    <Cell name="Drop to add (Motion + Lottie)" how="Box page, desktop. Drag any file from your computer onto this tile. A target fades in with the mascot waiting; on drop the lid opens, the file falls in, and its card lands in the list."
      controls={<button className="btn sm" onClick={simulate}>Simulate a drag</button>}>
      <div className="stage top" style={{ gap: 8 }}
        onDragOver={(e) => { e.preventDefault(); if (phase === "idle") setPhase("over"); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setPhase((p) => (p === "over" ? "idle" : p)); }}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; drop(f ? `${f.name} · ${(f.size / 1e6).toFixed(1)} MB` : undefined); }}>
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((it) => <ItemCard key={it.id} item={it} onDelete={() => remove(it.id)} />)}
        </AnimatePresence>
        <AnimatePresence>
          {phase !== "idle" && (
            <motion.div className="drop" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.18 }}>
              <div style={{ width: 110, height: 110 }}>
                <Lottie key={theme} lottieRef={lottie} src={LOTTIE.drop[theme]} loop={false} autoplay={false}
                  subscriptions={{ complete: () => { add(pending.current, "file"); setPhase("idle"); } }} />
              </div>
              <span>{phase === "over" ? "Drop to add it to grocery-run" : "Adding…"}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Cell>
  );
}

/* ---------------- Page ---------------- */
export default function App() {
  const [theme, setTheme] = useState<Theme>("light");
  const toggle = (e: React.MouseEvent) => {
    const next = theme === "light" ? "dark" : "light";
    const apply = () => { document.documentElement.classList.toggle("dark", next === "dark"); setTheme(next); };
    if (!document.startViewTransition || reduced()) return apply();
    const { clientX: x, clientY: y } = e;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(apply).ready.then(() =>
      document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 480, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" }));
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className="page">
        <div className="nav">
          <div className="logo"><span className="tile"><BoxIcon /></span>Box motion lab</div>
          <span className="sp" />
          <a className="btn" href="/playful.html" style={{ textDecoration: "none" }}>Playful box page</a>
          <button className="btn ic" aria-label="Switch theme" onClick={toggle}><Icon n={theme === "light" ? "moon" : "sun"} /></button>
        </div>
        <h1>Box, with a pulse</h1>
        <p className="lead">The mascot below is Box's own icon, animated with Lottie. The interface animations use Motion. Press the moon to see the theme switch, which uses the browser's View Transitions.</p>

        <h2>Lottie: the Box mascot</h2>
        <p className="lead">Five short clips built from the icon's own shapes, using Lottie's shape morphing: outlines change form over time instead of only moving or rotating. Each file is about 5 KB gzipped, with a light and a dark version.</p>
        <div className="lgrid">
          <Mascot kind="float" theme={theme} loop />
          <Mascot kind="drop" theme={theme} loop={false} />
          <Mascot kind="added" theme={theme} loop={false} />
          <Mascot kind="expired" theme={theme} loop={false} />
          <Mascot kind="loading" theme={theme} loop />
        </div>

        <h2>Motion: the interface</h2>
        <p className="lead">Springs and layout animation for the moments people repeat. All of them respect the reduced-motion setting.</p>
        <div className="grid">
          <NewItem />
          <DropToAdd theme={theme} />
          <Handoff />
          <CodeEntry />
          <CopyButton />
          <Headline />
        </div>
        <div className="foot">Prototype only. Nothing here is wired into the Box app yet.</div>
      </div>
    </MotionConfig>
  );
}
