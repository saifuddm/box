import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import confetti from "canvas-confetti";
import { Command } from "cmdk";
import useSound from "use-sound";
import { QRCodeSVG } from "qrcode.react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { BOX_PATH, BoxIcon, Icon, ItemRow, Mascot, reduced, spring, type Item, type Mood, type Theme } from "./parts";

const DAY = 24 * 3600 * 1000;
const SPRITE = { pop: [0, 120], swish: [170, 220], chime: [440, 460], tick: [950, 30] } as Record<string, [number, number]>;
const BOX_SHAPE = confetti.shapeFromPath({ path: BOX_PATH });
// Seconds tick every 1 s, so their roll must finish well before the next tick.
const FAST = { transformTiming: { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" }, spinTiming: { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" } };
const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());
let nextId = 10;
const newId = () => `i${nextId++}`;

const seed = (now: number): Item[] => [
  { id: "i1", kind: "note", text: "Grocery run\n☐ Lemons  ☐ Basil  ☑ Milk  ☑ Eggs\nPick up before 6pm", size: 64, added: now - 4 * 60e3 },
  { id: "i2", kind: "note", text: "Party plan: tacos, board games, Sam's place at 7", size: 48, added: now - 2 * 60e3 },
  { id: "i3", kind: "link", text: "", url: "https://maps.app.goo.gl/farmers-market", size: 38, added: now - 30e3 },
];

export default function Playful() {
  const [theme, setTheme] = useState<Theme>("light");
  const [now, setNow] = useState(() => Date.now());
  const [expiresAt, setExpiresAt] = useState(() => Date.now() + DAY - 5 * 60e3);
  const [items, setItems] = useState<Item[]>(() => seed(Date.now()));
  const [draft, setDraft] = useState("");
  const [mood, setMood] = useState<Mood>("idle");
  const [dragOver, setDragOver] = useState(false);
  const [palette, setPalette] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [code, setCode] = useState({ value: "7UC-QH3", until: Date.now() + 10 * 60e3 });
  const [handedOff, setHandedOff] = useState(false);
  const firstItemCelebrated = useRef(false);
  const mascotWrap = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const handoffRef = useRef<HTMLDivElement>(null);
  const [play] = useSound("/box-sounds.wav", { sprite: SPRITE, soundEnabled: soundOn, volume: 0.5 });
  const sfx = useCallback((id: "pop" | "swish" | "chime" | "tick") => play({ id }), [play]);
  const buzz = (ms: number) => navigator.vibrate?.(ms);

  const left = Math.max(0, expiresAt - now);
  const expired = left === 0;
  const lastHour = left < 3600e3;
  const restingMood: Mood = expired ? "wilt" : lastHour ? "nervous" : "idle";

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (mood === "idle" || mood === "nervous" || mood === "wilt") setMood(restingMood); }, [restingMood, mood]);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((l) => [...l.slice(-2), { id, text }]);
    setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), 2200);
  }, []);

  const celebrate = useCallback(() => {
    const r = mascotWrap.current?.getBoundingClientRect();
    const origin = r ? { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight } : { x: 0.5, y: 0.3 };
    const colors = theme === "light" ? ["#8839ef", "#fe640b", "#40a02b", "#04a5e5", "#ea76cb"] : ["#c6a0f6", "#f5a97f", "#a6da95", "#91d7e3", "#f5bde6"];
    confetti({ particleCount: 40, spread: 70, startVelocity: 32, origin, colors, shapes: [BOX_SHAPE], scalar: 1.6, ticks: 140, disableForReducedMotion: true });
    confetti({ particleCount: 50, spread: 100, startVelocity: 26, origin, colors, ticks: 120, disableForReducedMotion: true });
  }, [theme]);

  const addItems = useCallback((fresh: Omit<Item, "id" | "added" | "fresh">[]) => {
    if (expired || fresh.length === 0) return;
    const t = Date.now();
    setItems((l) => [...fresh.map((f) => ({ ...f, id: newId(), added: t, fresh: true })), ...l].slice(0, 25));
    setMood("drop");
    sfx("pop"); buzz(12);
    if (!firstItemCelebrated.current && items.length === 0) { firstItemCelebrated.current = true; celebrate(); sfx("chime"); toast("Your box has its first item"); }
  }, [expired, sfx, celebrate, toast, items.length]);

  const fromText = (text: string) => isUrl(text)
    ? { kind: "link" as const, text: "", url: text.trim(), size: text.length }
    : { kind: "note" as const, text, size: new Blob([text]).size };
  const fromFiles = (files: File[]) => files.map((f) => f.type.startsWith("image/")
    ? { kind: "image" as const, text: f.name, size: f.size, preview: URL.createObjectURL(f) }
    : { kind: "file" as const, text: f.name, size: f.size });

  const submit = () => { if (!draft.trim()) return; addItems([fromText(draft.trim())]); setDraft(""); };
  const pasteFromClipboard = async () => {
    try { const t = await navigator.clipboard.readText(); if (t.trim()) addItems([fromText(t.trim())]); else toast("The clipboard is empty"); }
    catch { toast("Allow clipboard access, or press ⌘V anywhere"); }
  };
  const remove = (id: string) => { setItems((l) => l.filter((x) => x.id !== id)); sfx("swish"); buzz(8); };
  const copyLink = () => { navigator.clipboard?.writeText(`${location.origin}/grocery-run`).catch(() => {}); sfx("tick"); toast("Link copied"); };
  const newCode = () => {
    const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const c = Array.from({ length: 6 }, () => A[Math.floor(Math.random() * A.length)]).join("");
    setCode({ value: `${c.slice(0, 3)}-${c.slice(3)}`, until: Date.now() + 10 * 60e3 });
    sfx("tick");
  };
  const handoffSucceeded = () => {
    setHandedOff(true); setMood("added"); celebrate(); sfx("chime"); buzz(20);
    toast("iPhone opened grocery-run");
    setTimeout(() => setHandedOff(false), 2600);
  };
  const toggleTheme = (e?: { clientX: number; clientY: number }) => {
    const next = theme === "light" ? "dark" : "light";
    const apply = () => { document.documentElement.classList.toggle("dark", next === "dark"); setTheme(next); };
    if (!document.startViewTransition || reduced()) return apply();
    const x = e?.clientX ?? innerWidth - 40, y = e?.clientY ?? 36;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(apply).ready.then(() => document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 480, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" }));
  };
  const toggleSound = () => { const on = !soundOn; setSoundOn(on); if (on) play({ id: "chime", forceSoundEnabled: true }); toast(on ? "Sounds on" : "Sounds off"); };

  // ⌘K anywhere; N focuses the composer when not typing.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((o) => !o); return; }
      const typing = (e.target as HTMLElement).closest("input,textarea,[contenteditable]");
      if (!typing && !palette && e.key.toLowerCase() === "n" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); composer.current?.focus(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [palette]);

  // Paste anywhere outside a text field, and drop files anywhere on the page.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea") || !e.clipboardData) return;
      const files = Array.from(e.clipboardData.files);
      const text = e.clipboardData.getData("text/plain").trim();
      if (!files.length && !text) return;
      e.preventDefault();
      addItems([...fromFiles(files), ...(text ? [fromText(text)] : [])]);
    };
    let depth = 0;
    const enter = (e: DragEvent) => { if (!e.dataTransfer?.types.includes("Files")) return; depth++; setDragOver(true); setMood((m) => (m === "wilt" ? m : "over")); };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) { setDragOver(false); setMood((m) => (m === "over" ? restingMood : m)); } };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => { e.preventDefault(); depth = 0; setDragOver(false); const f = Array.from(e.dataTransfer?.files ?? []); if (f.length) addItems(fromFiles(f)); else setMood(restingMood); };
    window.addEventListener("paste", paste); window.addEventListener("dragenter", enter); window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over); window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("paste", paste); window.removeEventListener("dragenter", enter); window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over); window.removeEventListener("drop", drop);
    };
  }, [addItems, restingMood]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    setItems((l) => arrayMove(l, l.findIndex((x) => x.id === e.active.id), l.findIndex((x) => x.id === e.over!.id)));
    sfx("tick");
  };

  const hours = Math.floor(left / 3600e3), mins = Math.floor((left % 3600e3) / 60e3), secs = Math.floor((left % 60e3) / 1000);
  const bytes = items.reduce((s, i) => s + i.size, 0);
  const codeLeft = Math.max(0, code.until - now);
  const run = (fn: () => void) => () => { setPalette(false); fn(); };

  const protobar = (
      <div className="protobar" role="group" aria-label="Prototype controls">
        <b>Prototype</b> <a href="/motion-lab.html" style={{ color: "#89b4fa" }}>Motion lab</a>
        <label className="row" style={{ gap: 6 }}>Time left
          <input type="range" min={0} max={24 * 60} step={1} value={Math.round(left / 60e3)}
            onChange={(e) => { setExpiresAt(Date.now() + Number(e.target.value) * 60e3); setNow(Date.now()); }} />
        </label>
        <button onClick={() => { setExpiresAt(Date.now() + 45 * 60e3); setNow(Date.now()); }}>Last hour</button>
        <button onClick={() => { setExpiresAt(Date.now() + 5e3); setNow(Date.now()); }}>Expire in 5s</button>
        <button onClick={handoffSucceeded}>Phone opened it</button>
        <button onClick={() => { setItems([]); firstItemCelebrated.current = false; setExpiresAt(Date.now() + DAY); setMood("idle"); }}>Empty box</button>
        <button onClick={() => { setItems(seed(Date.now())); setExpiresAt(Date.now() + DAY - 5 * 60e3); setMood("idle"); }}>Reset</button>
      </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      {protobar}
      <div className="pf">
        <div className="nav">
          <div className="logo"><span className="tile"><BoxIcon /></span>Box</div>
          <span className="sp" />
          <button className="kbar" onClick={() => setPalette(true)} aria-label="Open command menu"><Icon n="search" /><span className="hide-sm">Commands</span><span className="kbd">⌘K</span></button>
          <button className={`btn ic ${soundOn ? "on" : ""}`} aria-label={soundOn ? "Turn sounds off" : "Turn sounds on"} onClick={toggleSound}><Icon n={soundOn ? "sound" : "mute"} /></button>
          <button className="btn ic" aria-label="Switch theme" onClick={(e) => toggleTheme(e)}><Icon n={theme === "light" ? "moon" : "sun"} /></button>
        </div>

        <div className="head">
          <div ref={mascotWrap}>
            <Mascot mood={mood} theme={theme} onDone={() => setMood(restingMood)} onPoke={() => { sfx("pop"); buzz(10); }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="boxname">grocery-run</h1>
            <div className="chips">
              <span className={`chip ${expired || left < 600e3 ? "crit" : lastHour ? "warn" : ""}`}>
                <Icon n="clock" size={13} />
                {expired ? "Expired" : (
                  <NumberFlowGroup>
                    <span style={{ display: "inline-flex", alignItems: "baseline" }}>
                      {hours > 0 && <NumberFlow value={hours} suffix="h" />}
                      <NumberFlow value={mins} suffix="m" format={{ minimumIntegerDigits: hours > 0 ? 2 : 1 }} style={{ marginLeft: hours > 0 ? 4 : 0 }} />
                      {lastHour && <NumberFlow {...FAST} value={secs} suffix="s" format={{ minimumIntegerDigits: 2 }} style={{ marginLeft: 4 }} />}
                      <span style={{ marginLeft: 4 }}>left</span>
                    </span>
                  </NumberFlowGroup>
                )}
              </span>
              <span className="chip"><NumberFlow value={items.length} /> of 25 items</span>
              <span className="chip">{bytes < 1048576
                ? <NumberFlow value={bytes / 1024} format={{ maximumFractionDigits: 1 }} suffix=" KB of 50 MB" />
                : <NumberFlow value={bytes / 1048576} format={{ maximumFractionDigits: 1, minimumFractionDigits: 1 }} suffix=" MB of 50 MB" />}</span>
            </div>
          </div>
        </div>

        <div className="layout">
          <div>
            <div className="panel composer">
              <textarea ref={composer} value={draft} disabled={expired} placeholder={expired ? "This box has expired." : "Type a note, paste a link, or drop files anywhere…   (N to focus)"}
                onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }} />
              <div className="row">
                <button className="btn" onClick={pasteFromClipboard} disabled={expired}><Icon n="paste" /> Paste</button>
                <span className="sp" />
                <span className="muted hide-sm">⌘↵</span>
                <motion.button className="btn pri" onClick={submit} disabled={expired} whileTap={{ scale: 0.95 }}><Icon n="plus" /> Add</motion.button>
              </div>
            </div>

            <div className="list">
              {items.length === 0 ? <EmptyState theme={theme} expired={expired} /> : (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                    <AnimatePresence initial={false}>
                      {items.map((it) => <ItemRow key={it.id} item={it} now={now} onDelete={() => remove(it.id)} onCopied={() => sfx("tick")} />)}
                    </AnimatePresence>
                  </SortableContext>
                </DndContext>
              )}
              {items.length > 0 && <p className="muted" style={{ margin: "4px 0 0" }}>Drag ⠿ to reorder. Swipe a card left to delete it.</p>}
            </div>
          </div>

          <div className="side" ref={handoffRef}>
            <div className="panel">
              <div className="row" style={{ justifyContent: "space-between" }}><span className="name">Open on another device</span></div>
              <div className="row" style={{ flexWrap: "nowrap", gap: 14, alignItems: "center" }}>
                <div style={{ background: "#fff", padding: 6, borderRadius: 8, boxShadow: "0 0 0 1px var(--line)", lineHeight: 0, position: "relative" }}>
                  <QRCodeSVG value="https://box.saifuddm.work/grocery-run" size={96} fgColor="#4c4f69" />
                  <AnimatePresence>
                    {handedOff && (
                      <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring}
                        style={{ position: "absolute", inset: 0, borderRadius: 8, background: "rgb(64 160 43 / .92)", display: "grid", placeItems: "center", color: "#fff" }}>
                        <Icon n="check" size={44} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div key={code.value} className="code" style={{ fontSize: 24, lineHeight: "30px" }} initial="h" animate="s" exit={{ opacity: 0, y: -10 }}
                      variants={{ s: { transition: { staggerChildren: 0.04 } } }}>
                      {code.value.split("").map((ch, k) => <motion.span key={k} variants={{ h: { y: "100%", opacity: 0 }, s: { y: 0, opacity: 1 } }} transition={spring}>{ch}</motion.span>)}
                    </motion.div>
                  </AnimatePresence>
                  <span className="muted">Expires in <NumberFlow value={Math.floor(codeLeft / 60e3)} />:<NumberFlow {...FAST} value={Math.floor((codeLeft % 60e3) / 1000)} format={{ minimumIntegerDigits: 2 }} /></span>
                  <button className="btn sm" style={{ justifySelf: "start", marginTop: 4 }} onClick={newCode}>New code</button>
                </div>
              </div>
              <button className="btn" onClick={copyLink}><Icon n="link" /> Copy link</button>
            </div>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {dragOver && (
          <motion.div className="dropzone" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.16 }}>
            <Mascot mood="over" theme={theme} size={140} follow={false} />
            Drop to add it to grocery-run
          </motion.div>
        )}
      </AnimatePresence>

      <Command.Dialog open={palette} onOpenChange={setPalette} label="Command menu" overlayClassName="cmdk-overlay">
        <Command.Input placeholder="Type a command…" />
        <Command.List>
          <Command.Empty>No matching command.</Command.Empty>
          <Command.Group heading="This box">
            <Command.Item onSelect={run(() => composer.current?.focus())}><Icon n="note" /> Add a note<span className="kbd">N</span></Command.Item>
            <Command.Item onSelect={run(pasteFromClipboard)}><Icon n="paste" /> Paste from clipboard<span className="kbd">⌘V</span></Command.Item>
            <Command.Item onSelect={run(copyLink)}><Icon n="link" /> Copy box link</Command.Item>
            <Command.Item onSelect={run(() => { newCode(); handoffRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); })}><Icon n="phone" /> New pairing code</Command.Item>
          </Command.Group>
          <Command.Group heading="Preferences">
            <Command.Item onSelect={run(toggleSound)}><Icon n={soundOn ? "mute" : "sound"} /> {soundOn ? "Turn sounds off" : "Turn sounds on"}</Command.Item>
            <Command.Item onSelect={run(() => toggleTheme())}><Icon n={theme === "light" ? "moon" : "sun"} /> Switch to {theme === "light" ? "dark" : "light"} theme</Command.Item>
          </Command.Group>
          <Command.Group heading="Danger">
            <Command.Item className="danger" onSelect={run(() => toast("Delete would ask for confirmation first"))}><Icon n="trash" /> Delete this box…</Command.Item>
          </Command.Group>
        </Command.List>
      </Command.Dialog>

      <div className="toasts" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} layout className="toast" initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.96 }} transition={spring}>
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

    </MotionConfig>
  );
}

/** Empty box: after six idle seconds a tiny jellyfish swims across. */
function EmptyState({ theme, expired }: { theme: Theme; expired: boolean }) {
  const [swim, setSwim] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (expired || reduced()) return;
    let t = window.setTimeout(function go() { setSwim((s) => s + 1); t = window.setTimeout(go, 14000); }, 6000);
    const reset = () => { clearTimeout(t); t = window.setTimeout(function go() { setSwim((s) => s + 1); t = window.setTimeout(go, 14000); }, 6000); };
    window.addEventListener("pointermove", reset); window.addEventListener("keydown", reset);
    return () => { clearTimeout(t); window.removeEventListener("pointermove", reset); window.removeEventListener("keydown", reset); };
  }, [expired]);
  const w = ref.current?.clientWidth ?? 600;
  return (
    <div className="empty" ref={ref}>
      <div className="name" style={{ color: "var(--text)" }}>{expired ? "This box has expired" : "This box is empty"}</div>
      <div style={{ marginTop: 4, maxWidth: "48ch" }}>{expired ? "Its contents were deleted after 24 hours." : "Type above, press ⌘V anywhere, or drop files on the page. Everything shows up on your other devices."}</div>
      {swim > 0 && (
        <motion.div key={swim} className="swimmer" initial={{ x: -80, y: 30, rotate: 70 }} animate={{ x: w + 20, y: [30, 10, 40, 14, 30], rotate: 70 }} transition={{ duration: 6, ease: "linear" }}>
          <Mascot mood="nervous" theme={theme} size={64} follow={false} />
        </motion.div>
      )}
    </div>
  );
}
