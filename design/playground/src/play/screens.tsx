import { useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { LottieSvg as Lottie } from "lottie-react";
import { BoxIcon, Icon, Mascot, reduced, spring, unfurl, type Mood } from "../playful/parts";
import expiredLight from "../lottie/expired-light.json";
import expiredDark from "../lottie/expired-dark.json";
import { MIN_PASSWORD, Footer } from "./bits";
import { CodeInput, Nav, useUI } from "./ui";
import { fmtCode, generateName, generatePassword, go, useStore } from "./store";

const WORDS = ["note", "link", "photo", "file", "note"];
const fade = { initial: { opacity: 0, y: 16 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-40px" }, transition: { duration: 0.4, ease: "easeOut" } } as const;

function RotatingWord() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced()) { setI(WORDS.length - 1); return; }
    let k = 0;
    const t = setInterval(() => { k++; setI(k); if (k >= WORDS.length - 1) clearInterval(t); }, 1300);
    return () => clearInterval(t);
  }, []);
  return (
    <motion.span layout className="word" transition={spring}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={i} initial={{ y: "100%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-100%", opacity: 0 }} transition={spring}>{WORDS[i]}</motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

function useOpenCode() {
  const store = useStore();
  return (raw: string): "ok" | string => {
    const r = store.openCode(raw);
    if (r.ok) { setTimeout(() => go(`/b/${r.box}`), 650); return "ok"; }
    return r.reason === "expired" ? "That code has expired. Ask for a new one." : `No box uses ${fmtCode(raw)}. Check the code and try again.`;
  };
}

/* ---------------- Home ---------------- */
export function Home() {
  const ui = useUI();
  const store = useStore();
  const openCode = useOpenCode();
  const [mood, setMood] = useState<Mood>("idle");
  const [options, setOptions] = useState(false);
  const [name, setName] = useState(generateName);
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState("");
  const mascot = useRef<HTMLDivElement>(null);

  const create = (n: string, password?: string) => {
    const clean = n.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!clean) return setErr("Give the box a name, or use New box for a random one.");
    if (store.data.boxes[clean]) return setErr(`A box called ${clean} already exists. Try another name.`);
    if (password && password.length < MIN_PASSWORD) return setErr(`Passwords need at least ${MIN_PASSWORD} characters.`);
    store.createBox(clean, password || undefined);
    ui.sfx("pop");
    setMood("added");
    setTimeout(() => { go(`/b/${clean}`); ui.toast(password ? `Created ${clean}, locked with a password` : `Created ${clean}`); }, reduced() ? 0 : 700);
  };

  return (
    <div className="page">
      <Nav><a className="navl hide-sm" href="#/about">About</a><a className="navl hide-sm" href="#/why">Why</a></Nav>

      <section className="hero">
        <div className="hero-copy">
          <div ref={mascot} className="hero-mascot-sm"><Mascot mood={mood} theme={ui.theme} size={96} onDone={() => setMood("idle")} onPoke={() => { ui.sfx("pop"); ui.buzz(10); }} /></div>
          <h1 className="display"><LayoutGroup><motion.span layout>Move a </motion.span><RotatingWord /><br />between your devices.</LayoutGroup></h1>
          <p className="lead big">Drop a note, link, photo, or file into a box. Open it on your phone or any computer. It deletes itself after 24 hours.</p>

          <div className="row" style={{ gap: 12 }}>
            <motion.button className="btn pri lg" whileTap={{ scale: 0.96 }} onClick={() => create(generateName())}><Icon n="plus" size={18} /> New box</motion.button>
            <button className="btn ghost" aria-expanded={options} onClick={() => { setOptions((o) => !o); setErr(""); }}>
              <motion.span animate={{ rotate: options ? 90 : 0 }} style={{ display: "inline-grid" }}><Icon n="arrow" size={14} /></motion.span> Name it, add a password
            </button>
          </div>

          <AnimatePresence initial={false}>
            {options && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} style={{ overflow: "hidden" }}>
                <form className="panel options" onSubmit={(e) => { e.preventDefault(); create(name, pw); }}>
                  <label className="field"><span>Box name</span>
                    <span className="row nw"><input className="input mono" value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} maxLength={80} />
                      <button type="button" className="btn ic" aria-label="Another random name" onClick={() => { setName(generateName()); ui.sfx("tick"); }}>⟳</button></span>
                  </label>
                  <label className="field"><span>Password <span className="muted">optional, at least {MIN_PASSWORD} characters</span></span>
                    <span className="row nw">
                      <input className="input" type={showPw ? "text" : "password"} value={pw} placeholder="Leave empty for link-only access" onChange={(e) => { setPw(e.target.value); setErr(""); }} />
                      <button type="button" className="btn ic" aria-label={showPw ? "Hide password" : "Show password"} onClick={() => setShowPw((s) => !s)}><Icon n="eye" /></button>
                      <button type="button" className="btn" onClick={() => { setPw(generatePassword()); setShowPw(true); ui.sfx("tick"); }}>Generate</button>
                    </span>
                  </label>
                  <AnimatePresence>{err && <motion.div className="err" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{err}</motion.div>}</AnimatePresence>
                  <div className="row"><button className="btn pri" type="submit"><Icon n={pw ? "lock" : "plus"} /> Create {pw ? "locked box" : "box"}</button>
                    <span className="muted">The password is stretched in your browser before it leaves your device.</span></div>
                </form>
              </motion.div>
            )}
          </AnimatePresence>

          <div style={{ display: "grid", gap: 8 }}>
            <div className="muted">Opening a box from another device?</div>
            <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
              <CodeInput onDone={openCode} />
              <a className="btn" href="#/open?scan" style={{ textDecoration: "none" }}><Icon n="scan" /> Scan QR</a>
            </div>
          </div>

          <div className="trust">
            <span><Icon n="user" size={14} /> No account</span><span><Icon n="eye" size={14} /> Unlisted link</span>
            <span><Icon n="lock" size={14} /> Optional password</span><span><Icon n="hour" size={14} /> Deleted after 24 hours</span>
          </div>
        </div>

        <div className="hero-art">
          <div className="hero-mascot-lg"><Mascot mood={mood} theme={ui.theme} size={150} onDone={() => setMood("idle")} onPoke={() => { ui.sfx("pop"); ui.buzz(10); }} /></div>
          <Preview />
        </div>
      </section>

      <motion.section className="section" {...fade}>
        <h2>How it works</h2>
        <div className="steps">
          {[["Create a box", "One tap. No sign-up, no email, nothing to install."],
            ["Add anything", "Type, paste, or drop notes, links, photos, and files up to 50 MB."],
            ["Open it anywhere", "Scan the QR code or type the 6-character code on your other device."]].map(([t, d], i) => (
            <motion.div key={t} className="step" {...fade} transition={{ ...fade.transition, delay: i * 0.08 }}>
              <span className="num">{i + 1}</span><div><h3>{t}</h3><div className="muted">{d}</div></div>
            </motion.div>
          ))}
        </div>
      </motion.section>

      <motion.section className="section" {...fade}>
        <h2>What people use it for</h2>
        <div className="uses">
          {[["Grocery list for the family", "Everyone adds what is missing, and the list is gone tomorrow."],
            ["iPhone to Windows", "Move a photo or link across without signing in to anything."],
            ["Plan a party", "Food options, activities, and the address in one place."],
            ["Print at a public computer", "Open the PDF on the library PC without logging in to email."]].map(([t, d], i) => (
            <motion.div key={t} className="panel use" {...fade} transition={{ ...fade.transition, delay: i * 0.06 }} whileHover={{ y: -3 }}>
              <h3>{t}</h3><div className="muted">{d}</div>
            </motion.div>
          ))}
        </div>
      </motion.section>
      <Footer />
    </div>
  );
}

function Preview() {
  const store = useStore();
  const b = store.data.boxes["grocery-run"];
  const u = unfurl("https://maps.app.goo.gl/farmers-market");
  return (
    <motion.a href="#/b/grocery-run" className="win" whileHover={{ y: -4 }} transition={spring} aria-label="Open the example box grocery-run">
      <div className="winbar"><span className="dot" /><span className="dot" /><span className="dot" /><span className="url"><BoxIcon size={12} /> box.saifuddm.work/grocery-run</span></div>
      <div className="winbody">
        <div className="row"><span className="name" style={{ fontSize: 18 }}>grocery-run</span><span className="chip"><Icon n="clock" size={12} /> 23h left</span></div>
        <div className="wingrid">
          <div className="card col"><b>Grocery run</b><span className="muted">☐ Lemons ☐ Basil ☑ Milk ☑ Eggs</span>
            <div className="row nw" style={{ marginTop: 6 }}><span className="thumb sm" style={{ background: u.color }}>{u.mark}</span><span className="muted" style={{ minWidth: 0 }}>{u.title}</span></div></div>
          <div className="card col" style={{ alignItems: "flex-start" }}><b>Open on another device</b>
            <div className="row nw"><span style={{ background: "#fff", padding: 4, borderRadius: 6, lineHeight: 0 }}><QRCodeSVG value="https://box.saifuddm.work/grocery-run" size={64} fgColor="#4c4f69" /></span><span className="code" style={{ fontSize: 18 }}>7UC-QH3</span></div></div>
        </div>
        <span className="muted">{b ? `${b.items.length} items · open the example` : "Open the example"} →</span>
      </div>
    </motion.a>
  );
}

/* ---------------- Open with code ---------------- */
export function OpenScreen({ scan }: { scan: boolean }) {
  const ui = useUI();
  const openCode = useOpenCode();
  const [scanning, setScanning] = useState(scan);
  const [found, setFound] = useState(false);
  useEffect(() => {
    if (!scanning) return;
    setFound(false);
    const t1 = setTimeout(() => { setFound(true); ui.sfx("chime"); ui.buzz(20); }, 2200);
    const t2 = setTimeout(() => go("/b/grocery-run"), 3000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [scanning, ui]);
  return (
    <div className="page">
      <Nav />
      <div className="center">
        <a className="back" href="#/"><Icon n="back" /> Home</a>
        <h1 className="h1">Open a box</h1>
        <p className="lead">Type the 6-character code shown on the other device, or scan its QR code.</p>
        <LayoutGroup>
          <AnimatePresence mode="wait" initial={false}>
            {!scanning ? (
              <motion.div key="code" className="panel" style={{ padding: 20, gap: 16 }} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
                <CodeInput onDone={openCode} autoFocus size="lg" />
                <button className="btn" onClick={() => setScanning(true)}><Icon n="scan" /> Scan a QR code instead</button>
              </motion.div>
            ) : (
              <motion.div key="scan" className="panel" style={{ padding: 16, gap: 12 }} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
                <div className="viewfinder">
                  <div className="vf-scene"><QRCodeSVG value="https://box.saifuddm.work/grocery-run" size={140} fgColor="#4c4f69" style={{ transform: "rotate(-8deg)" }} /></div>
                  {!found && !reduced() && <motion.i className="scanline" animate={{ top: ["12%", "88%", "12%"] }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }} />}
                  {["tl", "tr", "bl", "br"].map((c) => <motion.i key={c} className={`corner ${c}`} animate={found ? { scale: 0.85, borderColor: "#40a02b" } : { scale: [1, 1.06, 1] }} transition={found ? spring : { duration: 1.4, repeat: Infinity }} />)}
                  <AnimatePresence>{found && <motion.div className="vf-found" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={spring}><Icon n="check" size={18} /> Found grocery-run</motion.div>}</AnimatePresence>
                </div>
                <div className="muted">Mock camera: the playground "finds" the example box after two seconds.</div>
                <button className="btn" onClick={() => setScanning(false)}>Type a code instead</button>
              </motion.div>
            )}
          </AnimatePresence>
        </LayoutGroup>
      </div>
    </div>
  );
}

/* ---------------- Expired / not found / about / why ---------------- */
export function Expired({ name }: { name: string }) {
  const ui = useUI();
  return (
    <div className="page"><Nav />
      <div className="center" style={{ justifyItems: "start" }}>
        <div style={{ width: 160, height: 160 }}><Lottie key={ui.theme} src={ui.theme === "light" ? expiredLight : expiredDark} loop={false} autoplay={!reduced()} /></div>
        <h1 className="h1">{name} has expired</h1>
        <p className="lead">Boxes delete themselves 24 hours after they're created, and everything in this one is gone. Make a new one and send it again.</p>
        <div className="row"><button className="btn pri" onClick={() => go("/new")}><Icon n="plus" /> New box</button><a className="btn" href="#/" style={{ textDecoration: "none" }}>Home</a></div>
      </div>
    </div>
  );
}

export function NotFound({ what }: { what: string }) {
  return (
    <div className="page"><Nav />
      <div className="center" style={{ justifyItems: "start" }}>
        <span className="tile" style={{ width: 64, height: 64, borderRadius: 16 }}><BoxIcon size={44} /></span>
        <h1 className="h1">There's no box called {what}</h1>
        <p className="lead">It may have been deleted, or the link has a typo. Boxes can't be listed or searched, so only the exact link or a pairing code opens one.</p>
        <div className="row"><a className="btn pri" href="#/open" style={{ textDecoration: "none" }}><Icon n="phone" /> Open with a code</a><a className="btn" href="#/" style={{ textDecoration: "none" }}>Home</a></div>
      </div>
    </div>
  );
}

export function TextPage({ kind }: { kind: "about" | "why" }) {
  const about = kind === "about";
  return (
    <div className="page"><Nav><a className="navl hide-sm" href="#/about">About</a><a className="navl hide-sm" href="#/why">Why</a></Nav>
      <article className="prose-page">
        <a className="back" href="#/"><Icon n="back" /> Home</a>
        {about ? <>
          <h1 className="h1">We are SUNKen SHIP</h1>
          <p className="lead big">A creative technology collective building tools, systems, and experiences for the sake of innovation, design, and curiosity rather than profit.</p>
          <div className="row"><a className="btn pri" href="mailto:technology@sunken-ships.com" style={{ textDecoration: "none" }}>Contact us</a><a className="btn" href="https://sunken-ships.com" target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>sunken-ships.com</a></div>
        </> : <>
          <h1 className="h1">Why we built Box</h1>
          <p className="lead big">To build something useful, and to build it in public. The code is open on GitHub, and feedback on the code, design, and ideas is welcome.</p>
          <h2>What we use it for</h2>
          <div className="uses" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
            {[["Grocery lists", "Shared with family so they can add anything I missed. It's gone in 24 hours, so I actually go shopping."],
              ["iPhone to Windows", "Passing things between devices without signing in to anything."],
              ["Planning a party", "Food options, activities, and locations with friends."],
              ["Public printers", "A friend sent a PDF to a library print computer."]].map(([t, d]) => <div key={t} className="panel use"><h3>{t}</h3><div className="muted">{d}</div></div>)}
          </div>
          <a className="btn" href="https://github.com/saifuddm/box" target="_blank" rel="noreferrer" style={{ textDecoration: "none", justifySelf: "start" }}>saifuddm/box on GitHub</a>
        </>}
      </article>
      <Footer />
    </div>
  );
}
