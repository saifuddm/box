import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { LottieSvg as Lottie } from "lottie-react";
import { QRCodeSVG } from "qrcode.react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { BoxIcon, Icon, ItemRow, Mascot, reduced, spring, type Item } from "../playful/parts";
import addedLight from "../lottie/added-light.json";
import addedDark from "../lottie/added-dark.json";
import { Expired } from "./screens";
import { Nav, useUI } from "./ui";
import { fmtCode, go, useMedia, useNow, useStore, type Box } from "./store";

const HOUR = 3600e3;
// Seconds tick every second, so their roll must finish well before the next tick.
const FAST = { transformTiming: { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" }, spinTiming: { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" } };
const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());
let nextId = 100;
const fromText = (text: string): Omit<Item, "id" | "added"> => isUrl(text)
  ? { kind: "link", text: "", url: text.trim(), size: text.length }
  : { kind: "note", text, size: new Blob([text]).size };
const fromFiles = (files: File[]): Omit<Item, "id" | "added">[] => files.map((f) => f.type.startsWith("image/")
  ? { kind: "image", text: f.name, size: f.size, preview: URL.createObjectURL(f) }
  : { kind: "file", text: f.name, size: f.size });

export function BoxRoute({ name }: { name: string }) {
  const store = useStore();
  const now = useNow();
  const box = store.data.boxes[name];
  if (!box) return null;
  if (box.expiresAt <= now) return <Expired name={name} />;
  if (box.password && !store.data.unlocked.includes(name)) return <Unlock box={box} />;
  return <BoxScreen box={box} now={now} />;
}

/* ---------------- Locked box ---------------- */
function Unlock({ box }: { box: Box }) {
  const ui = useUI();
  const store = useStore();
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [shake, setShake] = useState(0);
  const [ok, setOk] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 450)); // the real app stretches the password here
    setBusy(false);
    if (pw === box.password) {
      setOk(true); ui.sfx("chime"); ui.buzz(15);
      setTimeout(() => { store.unlock(box.name); if (remember) ui.toast("Remembered on this device for 24 hours"); }, reduced() ? 0 : 1600);
    } else { setErr("That password doesn't match. Check for typos and try again."); setShake((s) => s + 1); ui.buzz(40); }
  };
  return (
    <div className="page"><Nav />
      <div className="center">
        <a className="back" href="#/"><Icon n="back" /> Home</a>
        <motion.form className="panel" style={{ padding: 22, gap: 14 }} key={shake} animate={shake ? { x: [0, -10, 10, -7, 5, 0] } : {}} transition={{ duration: 0.4 }}
          onSubmit={(e) => { e.preventDefault(); if (pw && !ok) submit(); }}>
          <div className="row nw" style={{ gap: 14 }}>
            <div style={{ width: 64, height: 64, flex: "none" }}>
              {ok ? <Lottie key={ui.theme} src={ui.theme === "light" ? addedLight : addedDark} loop={false} autoplay={!reduced()} />
                : <span className="tile" style={{ width: 64, height: 64, borderRadius: 16 }}><Icon n="lock" size={28} /></span>}
            </div>
            <div><h1 className="h1" style={{ margin: 0, fontSize: 26, lineHeight: "32px" }}>{ok ? `Unlocking ${box.name}` : `${box.name} is locked`}</h1>
              <div className="muted">{ok ? "Password accepted." : "Enter the password whoever made this box shared with you."}</div></div>
          </div>
          <label className="field"><span>Password</span>
            <input className="input" type="password" autoFocus value={pw} disabled={ok} onChange={(e) => { setPw(e.target.value); setErr(""); }} placeholder="Password" /></label>
          <label className="row" style={{ gap: 8, fontSize: 14 }}><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device for 24 hours</label>
          <AnimatePresence>{err && <motion.div className="err" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{err}</motion.div>}</AnimatePresence>
          <div className="row"><button className="btn pri" type="submit" disabled={!pw || ok || busy}>{busy ? <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: "linear" }} style={{ display: "inline-grid" }}>◌</motion.span> : <Icon n="lock" />} {busy ? "Checking…" : "Unlock"}</button>
            <a className="btn" href="#/" style={{ textDecoration: "none" }}>Cancel</a></div>
        </motion.form>
      </div>
    </div>
  );
}

/* ---------------- The box ---------------- */
function BoxScreen({ box, now }: { box: Box; now: number }) {
  const ui = useUI();
  const store = useStore();
  const phone = useMedia("(max-width: 640px)");
  const wide = useMedia("(min-width: 900px)");
  const [draft, setDraft] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const handoffRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { name, items } = box;

  const left = Math.max(0, box.expiresAt - now);
  const lastHour = left < HOUR;
  const hours = Math.floor(left / HOUR), mins = Math.floor((left % HOUR) / 60e3), secs = Math.floor((left % 60e3) / 1000);
  const bytes = items.reduce((s, i) => s + i.size, 0);
  const code = store.codeFor(name);
  const codeLeft = code ? Math.max(0, code[1].until - now) : 0;

  const addItems = useCallback((fresh: Omit<Item, "id" | "added">[]) => {
    if (!fresh.length) return;
    if (items.length + fresh.length > 25) { ui.toast("A box holds up to 25 items"); return; }
    const t = Date.now();
    store.setItems(name, (l) => [...fresh.map((f) => ({ ...f, id: `n${nextId++}`, added: t, fresh: true })), ...l]);
    ui.sfx("pop"); ui.buzz(12);
    if (items.length === 0 && !store.data.celebrated.includes(name)) {
      store.markCelebrated(name); ui.celebrate(titleRef.current); ui.sfx("chime"); ui.toast("Your box has its first item");
    } else ui.toast(fresh.length > 1 ? `Added ${fresh.length} items` : "Added");
  }, [items.length, name, store, ui]);

  const submit = () => { if (!draft.trim()) return; addItems([fromText(draft.trim())]); setDraft(""); };
  const pasteFromClipboard = async () => {
    try { const t = await navigator.clipboard.readText(); if (t.trim()) addItems([fromText(t.trim())]); else ui.toast("The clipboard is empty"); }
    catch { ui.toast("Allow clipboard access, or press ⌘V anywhere on the page"); }
  };
  const remove = (id: string) => { store.setItems(name, (l) => l.filter((x) => x.id !== id)); ui.sfx("swish"); ui.buzz(8); };
  const toggleLine = (id: string, line: number) => {
    store.setItems(name, (l) => l.map((it) => {
      if (it.id !== id) return it;
      const lines = it.text.split("\n");
      lines[line] = lines[line].startsWith("- [x]") ? lines[line].replace("- [x]", "- [ ]") : lines[line].replace("- [ ]", "- [x]");
      return { ...it, text: lines.join("\n"), fresh: false };
    }));
    ui.sfx("tick"); ui.buzz(6);
  };
  const copyLink = () => { navigator.clipboard?.writeText(`https://box.saifuddm.work/${name}`).catch(() => {}); ui.sfx("tick"); ui.toast("Link copied"); };
  const newCode = () => { store.newCode(name); ui.sfx("tick"); };
  const handoff = () => {
    if (!code) store.newCode(name);
    setHandedOff(true); ui.celebrate(handoffRef.current ?? titleRef.current); ui.sfx("chime"); ui.buzz(20);
    ui.toast(`iPhone opened ${name}`);
    setTimeout(() => setHandedOff(false), 2600);
  };
  const doDelete = () => { store.deleteBox(name); ui.sfx("swish"); go("/"); setTimeout(() => ui.toast(`Deleted ${name}`), 50); };

  // Make sure a pairing code exists once the handoff card is visible.
  useEffect(() => { if (!code && (wide || handoffOpen || !phone)) store.newCode(name); }, [code, wide, handoffOpen, phone, name, store]);

  // ⌘K actions for this box.
  const { setPageActions } = ui;
  useEffect(() => {
    setPageActions({ heading: name, actions: [
      { id: "note", label: "Add a note", icon: "note", hint: "N", run: () => composer.current?.focus() },
      { id: "paste", label: "Paste from clipboard", icon: "paste", hint: "⌘V", run: pasteFromClipboard },
      { id: "attach", label: "Attach files", icon: "file", run: () => fileInput.current?.click() },
      { id: "link", label: "Copy box link", icon: "link", run: copyLink },
      { id: "code", label: "New pairing code", icon: "phone", run: () => { newCode(); setHandoffOpen(true); handoffRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); } },
      { id: "delete", label: "Delete this box…", icon: "trash", danger: true, run: () => setConfirmDelete(true) },
    ] });
    return () => setPageActions(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, setPageActions]);

  // N focuses the composer; paste anywhere; drop files anywhere; playground commands.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input,textarea,[contenteditable],[cmdk-dialog]");
      if (!typing && e.key.toLowerCase() === "n" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); composer.current?.focus(); }
    };
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea") || !e.clipboardData) return;
      const files = Array.from(e.clipboardData.files);
      const text = e.clipboardData.getData("text/plain").trim();
      if (!files.length && !text) return;
      e.preventDefault();
      addItems([...fromFiles(files), ...(text ? [fromText(text)] : [])]);
    };
    let depth = 0;
    const enter = (e: DragEvent) => { if (!e.dataTransfer?.types.includes("Files")) return; depth++; setDragOver(true); };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragOver(false); };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => { e.preventDefault(); depth = 0; setDragOver(false); addItems(fromFiles(Array.from(e.dataTransfer?.files ?? []))); };
    const cmd = (e: Event) => {
      const a = (e as CustomEvent).detail as string;
      if (a === "lastHour") store.setExpiry(name, 45 * 60e3);
      else if (a === "expireSoon") store.setExpiry(name, 5e3);
      else if (a === "fullDay") store.setExpiry(name, 24 * HOUR - 60e3);
      else if (a === "handoff") handoff();
      else if (a === "empty") store.setItems(name, () => []);
      else if (a === "dragover") { setDragOver(true); setTimeout(() => setDragOver(false), 1800); }
      else if (a === "remoteItem") addItems([{ kind: "note", text: "From iPhone: gate code 4412", size: 27 }]);
    };
    window.addEventListener("keydown", key); window.addEventListener("paste", paste); window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave); window.addEventListener("dragover", over); window.addEventListener("drop", drop);
    window.addEventListener("play:box", cmd);
    return () => {
      window.removeEventListener("keydown", key); window.removeEventListener("paste", paste); window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave); window.removeEventListener("dragover", over); window.removeEventListener("drop", drop);
      window.removeEventListener("play:box", cmd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addItems, name, store]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    store.setItems(name, (l) => arrayMove(l, l.findIndex((x) => x.id === e.active.id), l.findIndex((x) => x.id === e.over!.id)));
    ui.sfx("tick");
  };

  const handoffCard = (
    <div className="panel" ref={handoffRef}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="name">Open on another device</span>
        {phone && <button className="ib" aria-label="Close" onClick={() => setHandoffOpen(false)}><Icon n="x" /></button>}
      </div>
      <div className="row nw" style={{ gap: 14 }}>
        <motion.div initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} transition={{ delay: 0.1, duration: 0.5, ease: "easeOut" }}
          style={{ background: "#fff", padding: 6, borderRadius: 8, boxShadow: "0 0 0 1px var(--line)", lineHeight: 0, position: "relative", flex: "none" }}>
          <QRCodeSVG value={`https://box.saifuddm.work/${name}`} size={96} fgColor="#4c4f69" />
          <AnimatePresence>{handedOff && (
            <motion.div initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring}
              style={{ position: "absolute", inset: 0, borderRadius: 8, background: "rgb(64 160 43 / .92)", display: "grid", placeItems: "center", color: "#fff" }}><Icon n="check" size={44} /></motion.div>)}
          </AnimatePresence>
        </motion.div>
        <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div key={code?.[0] ?? "none"} className="code" style={{ fontSize: 24, lineHeight: "30px" }} initial="h" animate="s" exit={{ opacity: 0, y: -10 }}
              variants={{ s: { transition: { staggerChildren: 0.04 } } }}>
              {fmtCode(code?.[0] ?? "······").split("").map((ch, k) => <motion.span key={k} variants={{ h: { y: "100%", opacity: 0 }, s: { y: 0, opacity: 1 } }} transition={spring}>{ch}</motion.span>)}
            </motion.div>
          </AnimatePresence>
          <span className="muted">{codeLeft > 0 ? <>Expires in <NumberFlow value={Math.floor(codeLeft / 60e3)} />:<NumberFlow {...FAST} value={Math.floor((codeLeft % 60e3) / 1000)} format={{ minimumIntegerDigits: 2 }} /></> : "Code expired"}</span>
          <button className="btn sm" style={{ justifySelf: "start", marginTop: 4 }} onClick={newCode}>New code</button>
        </div>
      </div>
      <div className="muted">Scan with a phone camera, or enter the code at box.saifuddm.work/open</div>
    </div>
  );

  return (
    <div className="page">
      <Nav><a className="navl hide-sm" href="#/new">New box</a></Nav>

      <div className="boxhead">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h1 className="boxname" ref={titleRef}>{box.password && <span title="Locked with a password" style={{ verticalAlign: "middle", marginRight: 8, color: "var(--sub)" }}><Icon n="lock" size={22} /></span>}{name}</h1>
          <div className="chips">
            <span className={`chip ${left < 600e3 ? "crit" : lastHour ? "warn" : ""}`}>
              <Icon n="clock" size={13} />
              <NumberFlowGroup>
                <span style={{ display: "inline-flex", alignItems: "baseline" }}>
                  {hours > 0 && <NumberFlow value={hours} suffix="h" />}
                  <NumberFlow value={mins} suffix="m" format={{ minimumIntegerDigits: hours > 0 ? 2 : 1 }} style={{ marginLeft: hours > 0 ? 4 : 0 }} />
                  {lastHour && <NumberFlow {...FAST} value={secs} suffix="s" format={{ minimumIntegerDigits: 2 }} style={{ marginLeft: 4 }} />}
                  <span style={{ marginLeft: 4 }}>left</span>
                </span>
              </NumberFlowGroup>
            </span>
            <span className="chip"><NumberFlow value={items.length} /> of 25 items</span>
            <span className="chip">{bytes < 1048576
              ? <NumberFlow value={bytes / 1024} format={{ maximumFractionDigits: 1 }} suffix=" KB of 50 MB" />
              : <NumberFlow value={bytes / 1048576} format={{ maximumFractionDigits: 1, minimumFractionDigits: 1 }} suffix=" MB of 50 MB" />}</span>
          </div>
        </div>
        <div className="row nw" style={{ position: "relative" }}>
          {!phone && <button className="btn" onClick={copyLink}><Icon n="link" /> Copy link</button>}
          <button className={`btn ic ${menu ? "on" : ""}`} aria-label="More actions" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Icon n="more" /></button>
          <AnimatePresence>
            {menu && <>
              <div style={{ position: "fixed", inset: 0, zIndex: 20 }} onClick={() => setMenu(false)} />
              <motion.div className="menu" initial={{ opacity: 0, scale: 0.95, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} transition={{ duration: 0.14 }} style={{ transformOrigin: "top right" }}>
                <button className="mi" onClick={() => { setMenu(false); copyLink(); }}><Icon n="link" /> Copy link</button>
                <button className="mi" onClick={() => { setMenu(false); newCode(); setHandoffOpen(true); }}><Icon n="phone" /> New pairing code</button>
                <button className="mi" onClick={() => { setMenu(false); ui.setPalette(true); }}><Icon n="search" /> All commands <span className="kbd" style={{ marginLeft: "auto" }}>⌘K</span></button>
                <div className="sep" />
                <button className="mi red" onClick={() => { setMenu(false); setConfirmDelete(true); }}><Icon n="trash" /> Delete box…</button>
              </motion.div>
            </>}
          </AnimatePresence>
        </div>
      </div>

      <div className="layout">
        <div style={{ minWidth: 0 }}>
          {phone && (
            <LayoutGroup>
              <AnimatePresence mode="popLayout" initial={false}>
                {!handoffOpen
                  ? <motion.button key="b" layoutId="handoff" className="btn pri" style={{ width: "100%", height: 46, marginBottom: 14, borderRadius: 12 }} onClick={() => setHandoffOpen(true)} transition={spring}>
                      <motion.span layout="position" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}><Icon n="phone" /> Open on another device</motion.span></motion.button>
                  : <motion.div key="c" layoutId="handoff" style={{ marginBottom: 14, borderRadius: 16 }} transition={spring}>{handoffCard}</motion.div>}
              </AnimatePresence>
            </LayoutGroup>
          )}

          <div className="panel composer">
            <textarea ref={composer} value={draft} placeholder={phone ? "Type a note or paste a link…" : "Type a note, paste a link, or drop files anywhere…   (N to focus)"}
              onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }} />
            <div className="row nw">
              <button className={`btn ${phone ? "ic" : ""}`} onClick={() => fileInput.current?.click()} aria-label="Attach files">📎{phone ? "" : " Attach"}</button>
              <button className="btn" onClick={pasteFromClipboard}><Icon n="paste" /> Paste</button>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addItems(fromFiles(Array.from(e.target.files ?? []))); e.target.value = ""; }} />
              <span className="sp" />
              {!phone && <span className="muted">⌘↵</span>}
              <motion.button className="btn pri" onClick={submit} disabled={!draft.trim()} whileTap={{ scale: 0.95 }}><Icon n="plus" /> Add</motion.button>
            </div>
          </div>

          <div className="list">
            {items.length === 0 ? <EmptyState /> : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                  <AnimatePresence initial={false}>
                    {items.map((it) => <ItemRow key={it.id} item={it} now={now} onDelete={() => remove(it.id)} onCopied={() => { ui.sfx("tick"); ui.toast("Copied"); }}
                      onToggle={(line) => toggleLine(it.id, line)} onToast={ui.toast} />)}
                  </AnimatePresence>
                </SortableContext>
              </DndContext>
            )}
            {items.length > 1 && <p className="muted" style={{ margin: "4px 0 0" }}>Drag ⠿ to reorder.{phone ? " Swipe a card left to delete it." : " Swipe a card left, or press ×, to delete it."}</p>}
          </div>
        </div>
        {!phone && <div className="side">{handoffCard}</div>}
      </div>

      <AnimatePresence>
        {dragOver && (
          <motion.div className="dropzone" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.16 }}>
            <Mascot mood="over" theme={ui.theme} size={140} follow={false} />
            Drop to add it to {name}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {confirmDelete && (
          <motion.div className="modal-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirmDelete(false)}>
            <motion.div className="modal" role="alertdialog" aria-labelledby="del-title" initial={{ scale: 0.94, y: 10 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96, opacity: 0 }} transition={spring} onClick={(e) => e.stopPropagation()}>
              <h2 id="del-title" style={{ margin: 0, fontSize: 20 }}>Delete {name}?</h2>
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>This removes the box and its {items.length} item{items.length === 1 ? "" : "s"} right away, on every device. It can't be undone.</p>
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button className="btn" autoFocus onClick={() => setConfirmDelete(false)}>Cancel</button>
                <button className="btn danger" onClick={doDelete}><Icon n="trash" /> Delete box</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="empty">
      <span className="tile" style={{ width: 44, height: 44, borderRadius: 12 }}><BoxIcon size={30} /></span>
      <div className="name" style={{ color: "var(--text)", marginTop: 10 }}>This box is empty</div>
      <div style={{ marginTop: 4, maxWidth: "48ch" }}>Type above, press ⌘V anywhere, or drop files on the page. Everything shows up on your other devices.</div>
    </div>
  );
}
