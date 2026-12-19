import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./shell.css";

/* The playground: controls on the left, the Box app in a device frame on the right. */

const DEVICES = { phone: { w: 390, h: 844, label: "Phone" }, tablet: { w: 820, h: 1180, label: "Tablet" }, desktop: { w: 1440, h: 900, label: "Desktop" } } as const;
type Device = keyof typeof DEVICES;

const SCREENS: { route: string; label: string; note: string }[] = [
  { route: "/", label: "Home", note: "Animated mascot, rotating headline, New box, options, code entry" },
  { route: "/open", label: "Open with a code", note: "Try 7UC-QH3, P4R-TY7, OLD-123, or a wrong code" },
  { route: "/open?scan", label: "Scan a QR code", note: "Mock camera that finds grocery-run" },
  { route: "/b/grocery-run", label: "Box: grocery-run", note: "Full box page with mock items" },
  { route: "/new", label: "New empty box", note: "Creates a box with a random name" },
  { route: "/b/party-plan", label: "Locked box: party-plan", note: "Password: tacos2026" },
  { route: "/b/old-notes", label: "Expired box", note: "What a dead link shows" },
  { route: "/b/does-not-exist", label: "Not found", note: "Typo or deleted box" },
  { route: "/about", label: "About", note: "" },
  { route: "/why", label: "Why", note: "" },
];

const BOX_ACTIONS: { action: string; label: string }[] = [
  { action: "handoff", label: "Phone opened it" },
  { action: "remoteItem", label: "Item arrives from iPhone" },
  { action: "dragover", label: "Show file drag-over" },
  { action: "lastHour", label: "Jump to last hour" },
  { action: "expireSoon", label: "Expire in 5 seconds" },
  { action: "fullDay", label: "Back to 24 hours" },
  { action: "empty", label: "Empty the box" },
];

function Shell() {
  const [device, setDevice] = useState<Device>(() => (innerWidth < 700 ? "phone" : "desktop"));
  const [route, setRoute] = useState("/");
  const [theme, setTheme] = useState("light");
  const [sound, setSound] = useState(false);
  const [scale, setScale] = useState(1);
  const [panel, setPanel] = useState(innerWidth >= 700);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const d = DEVICES[device];

  const send = (msg: object) => frame.current?.contentWindow?.postMessage(msg, "*");
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data ?? {};
      if (m.type === "route") setRoute(m.route);
      if (m.type === "theme") setTheme(m.theme);
      if (m.type === "sound") setSound(m.on);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);

  useLayoutEffect(() => {
    const el = stage.current!;
    const fit = () => {
      const pad = device === "phone" ? 56 : 40;
      setScale(Math.min(1, (el.clientWidth - pad) / d.w, (el.clientHeight - pad) / d.h));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [d, device]);

  const onBox = route.startsWith("/b/");
  const nav = (r: string) => { send({ type: "nav", route: r }); if (innerWidth < 700) setPanel(false); };

  return (
    <div className="shell">
      <aside className={`ctl ${panel ? "open" : ""}`}>
        <div className="brand"><span className="bt">Box</span> playground <span className="tag">mock data</span>
          <button className="x only-sm" aria-label="Close controls" onClick={() => setPanel(false)}>×</button></div>

        <section>
          <h3>Device</h3>
          <div className="seg">{(Object.keys(DEVICES) as Device[]).map((k) => (
            <button key={k} aria-pressed={device === k} onClick={() => setDevice(k)}>{DEVICES[k].label}<small>{DEVICES[k].w}</small></button>))}</div>
          <div className="pair">
            <button onClick={() => send({ type: "toggleTheme" })}>{theme === "light" ? "☾ Dark theme" : "☀ Light theme"}</button>
            <button onClick={() => send({ type: "toggleSound" })}>{sound ? "🔊 Sounds on" : "🔈 Sounds off"}</button>
          </div>
          <button className="wide" onClick={() => send({ type: "palette" })}>⌘K Command menu</button>
        </section>

        <section>
          <h3>Screens</h3>
          <div className="screens">{SCREENS.map((s) => {
            const here = route === s.route;
            return (
              <button key={s.route} className={here ? "here" : ""} onClick={() => nav(s.route)}>
                <span>{s.label}</span>{s.note && <small>{s.note}</small>}
              </button>
            );
          })}</div>
        </section>

        <section>
          <h3>On the box page {onBox ? "" : <small>(open a box first)</small>}</h3>
          <div className="actions">{BOX_ACTIONS.map((a) => (
            <button key={a.action} disabled={!onBox} onClick={() => send({ type: "box", action: a.action })}>{a.label}</button>))}</div>
        </section>

        <section>
          <h3>Mock data</h3>
          <table className="mock"><tbody>
            <tr><td><code>7UC-QH3</code></td><td>opens grocery-run</td></tr>
            <tr><td><code>P4R-TY7</code></td><td>opens party-plan (locked)</td></tr>
            <tr><td><code>OLD-123</code></td><td>an expired code</td></tr>
            <tr><td><code>tacos2026</code></td><td>party-plan's password</td></tr>
          </tbody></table>
          <p className="hint">Also try: drop a real file or image on a box page, paste with ⌘V, drag ⠿ to reorder, swipe a card left, tick a checklist, poke the mascot on the home page.</p>
          <button className="wide danger" onClick={() => send({ type: "reset" })}>Reset all mock data</button>
        </section>

        <section>
          <h3>Earlier experiments</h3>
          <div className="links"><a href="/motion-lab.html">Motion lab</a><a href="/playful.html">Playful box page</a><a href="/strip.html">Lottie filmstrip</a></div>
        </section>
      </aside>

      <main className="stage" ref={stage}>
        <div className="topbar">
          <button className="only-sm" onClick={() => setPanel(true)}>☰ Controls</button>
          <span className="where"><span className="url">box.saifuddm.work{route === "/" ? "" : route.replace(/^\/b/, "")}</span></span>
          <span className="dim">{d.w} × {d.h} · {Math.round(scale * 100)}%</span>
        </div>
        <div className={`device ${device}`} style={{ width: d.w * scale, height: d.h * scale }}>
          <iframe ref={frame} title="Box app" src="/app.html#/" style={{ width: d.w, height: d.h, transform: `scale(${scale})` }} />
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Shell />);
