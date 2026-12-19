import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import confetti from "canvas-confetti";
import useSound from "use-sound";
import { Command } from "cmdk";
import { BOX_PATH, BoxIcon, Icon, reduced, spring, type Theme } from "../playful/parts";
import { go, useStore } from "./store";

/* App-wide services: theme, sound, toasts, confetti, the ⌘K menu, and the bridge to the playground controls. */

const SPRITE = { pop: [0, 120], swish: [170, 220], chime: [440, 460], tick: [950, 30] } as Record<string, [number, number]>;
const BOX_SHAPE = confetti.shapeFromPath({ path: BOX_PATH });
export type Sfx = "pop" | "swish" | "chime" | "tick";
export type PaletteAction = { id: string; label: string; icon: string; hint?: string; danger?: boolean; run: () => void };

function useUIValue() {
  const [theme, setTheme] = useState<Theme>(() => (sessionStorage.getItem("box-theme") as Theme) || "light");
  const [soundOn, setSoundOn] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [palette, setPalette] = useState(false);
  const [pageActions, setPageActions] = useState<{ heading: string; actions: PaletteAction[] } | null>(null);
  const [play] = useSound("/box-sounds.wav", { sprite: SPRITE, soundEnabled: soundOn, volume: 0.5 });

  useEffect(() => { document.documentElement.classList.toggle("dark", theme === "dark"); sessionStorage.setItem("box-theme", theme); parent.postMessage({ type: "theme", theme }, "*"); }, [theme]);
  useEffect(() => { parent.postMessage({ type: "sound", on: soundOn }, "*"); }, [soundOn]);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((l) => [...l.slice(-2), { id, text }]);
    setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), 2400);
  }, []);
  const sfx = useCallback((id: Sfx) => play({ id }), [play]);
  const buzz = useCallback((ms: number) => { navigator.vibrate?.(ms); }, []);
  const celebrate = useCallback((from?: Element | null) => {
    const r = from?.getBoundingClientRect();
    const origin = r ? { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight } : { x: 0.5, y: 0.3 };
    const colors = theme === "light" ? ["#8839ef", "#fe640b", "#40a02b", "#04a5e5", "#ea76cb"] : ["#c6a0f6", "#f5a97f", "#a6da95", "#91d7e3", "#f5bde6"];
    confetti({ particleCount: 36, spread: 70, startVelocity: 32, origin, colors, shapes: [BOX_SHAPE], scalar: 1.6, ticks: 140, disableForReducedMotion: true });
    confetti({ particleCount: 50, spread: 100, startVelocity: 26, origin, colors, ticks: 120, disableForReducedMotion: true });
  }, [theme]);
  const toggleTheme = useCallback((e?: { clientX: number; clientY: number }) => {
    const next: Theme = theme === "light" ? "dark" : "light";
    if (!document.startViewTransition || reduced()) return setTheme(next);
    const x = e?.clientX ?? innerWidth - 40, y = e?.clientY ?? 36;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(() => { document.documentElement.classList.toggle("dark", next === "dark"); setTheme(next); }).ready.then(() =>
      document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 480, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" }));
  }, [theme]);
  const toggleSound = useCallback(() => {
    setSoundOn((on) => { if (!on) play({ id: "chime", forceSoundEnabled: true }); return !on; });
  }, [play]);

  return useMemo(() => ({ theme, toggleTheme, soundOn, toggleSound, toast, toasts, sfx, buzz, celebrate, palette, setPalette, pageActions, setPageActions }),
    [theme, toggleTheme, soundOn, toggleSound, toast, toasts, sfx, buzz, celebrate, palette, pageActions]);
}

type UI = ReturnType<typeof useUIValue>;
const Ctx = createContext<UI | null>(null);
export const useUI = () => useContext(Ctx)!;

export function UIProvider({ children }: { children: ReactNode }) {
  const ui = useUIValue();
  const store = useStore();
  const latest = useRef({ ui, store });
  latest.current = { ui, store };

  // ⌘K anywhere.
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ui.setPalette((o) => !o); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [ui]);

  // Commands from the playground controls. Box-specific ones are re-dispatched for the box screen.
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const m = e.data ?? {};
      const { ui, store } = latest.current;
      if (m.type === "nav") go(m.route);
      else if (m.type === "toggleTheme") ui.toggleTheme();
      else if (m.type === "toggleSound") ui.toggleSound();
      else if (m.type === "palette") ui.setPalette(true);
      else if (m.type === "reset") { store.reset(); go("/"); ui.toast("Mock data reset"); }
      else if (m.type === "box") window.dispatchEvent(new CustomEvent("play:box", { detail: m.action }));
    };
    window.addEventListener("message", on);
    parent.postMessage({ type: "ready" }, "*");
    return () => window.removeEventListener("message", on);
  }, []);

  return (
    <Ctx.Provider value={ui}>
      {children}
      <Palette />
      <div className="toasts" aria-live="polite">
        <AnimatePresence>
          {ui.toasts.map((t) => (
            <motion.div key={t.id} layout className="toast" initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.96 }} transition={spring}>{t.text}</motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

function Palette() {
  const ui = useUI();
  const store = useStore();
  const run = (fn: () => void) => () => { ui.setPalette(false); setTimeout(fn, 60); };
  const boxes = Object.values(store.data.boxes);
  return (
    <Command.Dialog open={ui.palette} onOpenChange={ui.setPalette} label="Command menu" overlayClassName="cmdk-overlay">
      <Command.Input placeholder="Type a command or a box name…" />
      <Command.List>
        <Command.Empty>No matching command.</Command.Empty>
        {ui.pageActions && (
          <Command.Group heading={ui.pageActions.heading}>
            {ui.pageActions.actions.map((a) => (
              <Command.Item key={a.id} className={a.danger ? "danger" : ""} onSelect={run(a.run)}><Icon n={a.icon} /> {a.label}{a.hint && <span className="kbd">{a.hint}</span>}</Command.Item>
            ))}
          </Command.Group>
        )}
        <Command.Group heading="Go to">
          <Command.Item onSelect={run(() => go("/new"))}><Icon n="plus" /> New box</Command.Item>
          <Command.Item onSelect={run(() => go("/open"))}><Icon n="phone" /> Open with a code</Command.Item>
          <Command.Item onSelect={run(() => go("/"))}><BoxIcon size={16} /> Home</Command.Item>
          {boxes.map((b) => <Command.Item key={b.name} value={`box ${b.name}`} onSelect={run(() => go(`/b/${b.name}`))}><Icon n={b.password ? "lock" : "file"} /> {b.name}</Command.Item>)}
        </Command.Group>
        <Command.Group heading="Preferences">
          <Command.Item onSelect={run(ui.toggleSound)}><Icon n={ui.soundOn ? "mute" : "sound"} /> {ui.soundOn ? "Turn sounds off" : "Turn sounds on"}</Command.Item>
          <Command.Item onSelect={run(() => ui.toggleTheme())}><Icon n={ui.theme === "light" ? "moon" : "sun"} /> Switch to {ui.theme === "light" ? "dark" : "light"} theme</Command.Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}

/** The top bar every screen shares. */
export function Nav({ children }: { children?: ReactNode }) {
  const ui = useUI();
  return (
    <div className="nav">
      <a className="logo" href="#/" style={{ textDecoration: "none", color: "inherit" }}><span className="tile"><BoxIcon /></span>Box</a>
      <span className="sp" />
      {children}
      <button className="kbar" onClick={() => ui.setPalette(true)} aria-label="Open command menu"><Icon n="search" /><span className="hide-sm">Commands</span><span className="kbd hide-sm">⌘K</span></button>
      <button className={`btn ic ${ui.soundOn ? "on" : ""}`} aria-label={ui.soundOn ? "Turn sounds off" : "Turn sounds on"} onClick={ui.toggleSound}><Icon n={ui.soundOn ? "sound" : "mute"} /></button>
      <button className="btn ic" aria-label="Switch theme" onClick={(e) => ui.toggleTheme(e)}><Icon n={ui.theme === "light" ? "moon" : "sun"} /></button>
    </div>
  );
}

/** Six code cells over one real input: springs as cells fill, shakes on a bad code, turns green on a good one. */
export function CodeInput({ onDone, autoFocus, size = "md" }: { onDone: (raw: string) => Promise<"ok" | string> | "ok" | string; autoFocus?: boolean; size?: "md" | "lg" }) {
  const [raw, setRaw] = useState("");
  const [state, setState] = useState<"" | "ok" | "bad">("");
  const [msg, setMsg] = useState("");
  const [shake, setShake] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const ui = useUI();
  const submit = async (v: string) => {
    const r = await onDone(v);
    if (r === "ok") { setState("ok"); setMsg(""); ui.sfx("chime"); ui.buzz(15); }
    else { setState("bad"); setMsg(r); setShake((s) => s + 1); ui.buzz(40); }
  };
  const ring = state === "ok" ? "var(--green)" : state === "bad" ? "var(--red)" : "var(--mauve)";
  const cell = size === "lg" ? { w: 46, h: 58, f: 26 } : { w: 38, h: 48, f: 20 };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <motion.div className="cells" style={{ position: "relative", width: "fit-content" }} animate={shake ? { x: [0, -10, 10, -7, 5, 0] } : {}} key={shake} transition={{ duration: 0.4 }}
        onClick={() => input.current?.focus()}>
        {[0, 1, 2, -1, 3, 4, 5].map((k) => k < 0 ? <span key="d" className="muted">–</span> : (
          <motion.div key={`${k}-${raw[k] ?? ""}`} className="ccell" initial={raw[k] ? { scale: 0.8 } : false} animate={{ scale: 1 }} transition={{ type: "spring", bounce: 0.5, duration: 0.3 }}
            style={{ width: cell.w, height: cell.h, fontSize: cell.f, background: "var(--surface)", boxShadow: raw[k] || k === raw.length ? `0 0 0 2px ${ring}` : "inset 0 0 0 1px var(--line2)" }}>{raw[k] ?? ""}</motion.div>
        ))}
        <input ref={input} autoFocus={autoFocus} value={raw} inputMode="text" autoCapitalize="characters" autoComplete="one-time-code" spellCheck={false} aria-label="6-character pairing code"
          style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", cursor: "text" }}
          onChange={(e) => {
            const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
            if (v.length > raw.length) ui.sfx("tick");
            setRaw(v); setState(""); setMsg("");
            if (v.length === 6) submit(v);
          }} />
      </motion.div>
      <AnimatePresence mode="wait">
        {msg && <motion.div key={msg} className="muted" style={{ color: "var(--red)" }} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{msg}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
