import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Item } from "../playful/parts";

/* Mock backend for the playground. Everything lives in memory (and sessionStorage, so a reload keeps it). */

export type Box = { name: string; password?: string; createdAt: number; expiresAt: number; items: Item[] };
export type Code = { box: string; until: number };
type Data = { boxes: Record<string, Box>; codes: Record<string, Code>; unlocked: string[]; celebrated: string[] };

const MIN = 60e3, HOUR = 3600e3, DAY = 24 * HOUR;
export const DEMO_PASSWORD = "tacos2026";

function seed(): Data {
  const now = Date.now();
  return {
    boxes: {
      "grocery-run": {
        name: "grocery-run", createdAt: now - 5 * MIN, expiresAt: now + DAY - 5 * MIN,
        items: [
          { id: "g1", kind: "note", text: "Grocery run\n- [ ] Lemons\n- [ ] Basil\n- [x] Milk\n- [x] Eggs\nPick up before 6pm", size: 64, added: now - 4 * MIN },
          { id: "g2", kind: "note", text: "Party plan: tacos, board games, Sam's place at 7", size: 48, added: now - 2 * MIN },
          { id: "g3", kind: "link", text: "", url: "https://maps.app.goo.gl/farmers-market", size: 38, added: now - 40e3 },
          { id: "g4", kind: "file", text: "recipe-card.pdf", size: 1_843_200, added: now - 20e3 },
        ],
      },
      "party-plan": {
        name: "party-plan", password: DEMO_PASSWORD, createdAt: now - 3 * HOUR, expiresAt: now + 21 * HOUR,
        items: [
          { id: "p1", kind: "note", text: "Saturday at 7. Bring a board game.\n- [x] Tortillas\n- [ ] Salsa\n- [ ] Lime", size: 80, added: now - 2 * HOUR },
          { id: "p2", kind: "link", text: "", url: "https://youtu.be/taco-night", size: 28, added: now - HOUR },
        ],
      },
      "old-notes": { name: "old-notes", createdAt: now - 26 * HOUR, expiresAt: now - 2 * HOUR, items: [] },
    },
    codes: {
      "7UCQH3": { box: "grocery-run", until: now + 10 * MIN },
      "P4RTY7": { box: "party-plan", until: now + 10 * MIN },
      "OLD123": { box: "old-notes", until: now - MIN },
    },
    unlocked: [],
    celebrated: [],
  };
}

const ADJ = ["brave", "bright", "calm", "clever", "cozy", "curious", "gentle", "golden", "happy", "kind", "lucky", "merry", "nimble", "quiet", "rapid", "steady", "sunny", "tidy", "vivid", "wise"];
const NOUN = ["anchor", "bridge", "cabin", "cloud", "comet", "forest", "harbor", "lantern", "meadow", "moon", "planet", "river", "rocket", "shell", "signal", "sparrow", "stone", "trail", "wave", "window"];
const OBJ = ["basket", "button", "circle", "garden", "island", "key", "map", "note", "paper", "pencil", "pocket", "ribbon", "sail", "seed", "spark", "ticket", "tower", "vessel", "wheel", "whistle"];
const pick = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)];
export const generateName = () => `${pick(ADJ)}-${pick(NOUN)}-${pick(OBJ)}`;
export const generatePassword = () => Array.from({ length: 3 }, () => pick([...NOUN, ...OBJ])).join("-") + Math.floor(Math.random() * 90 + 10);
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const fmtCode = (raw: string) => (raw.length > 3 ? `${raw.slice(0, 3)}-${raw.slice(3)}` : raw);

export type OpenResult = { ok: true; box: string } | { ok: false; reason: "invalid" | "expired" };

function useStoreValue() {
  const [data, setData] = useState<Data>(() => {
    try { const s = sessionStorage.getItem("box-play"); if (s) return JSON.parse(s); } catch { /* fresh */ }
    return seed();
  });
  useEffect(() => { sessionStorage.setItem("box-play", JSON.stringify(data)); }, [data]);

  const updateBox = useCallback((name: string, fn: (b: Box) => Box) =>
    setData((d) => (d.boxes[name] ? { ...d, boxes: { ...d.boxes, [name]: fn(d.boxes[name]) } } : d)), []);

  return useMemo(() => ({
    data,
    reset: () => setData(seed()),
    createBox: (name: string, password?: string) => {
      const now = Date.now();
      setData((d) => ({ ...d, boxes: { ...d.boxes, [name]: { name, password, createdAt: now, expiresAt: now + DAY, items: [] } }, unlocked: password ? [...d.unlocked, name] : d.unlocked }));
    },
    deleteBox: (name: string) => setData((d) => { const boxes = { ...d.boxes }; delete boxes[name]; return { ...d, boxes }; }),
    setItems: (name: string, fn: (items: Item[]) => Item[]) => updateBox(name, (b) => ({ ...b, items: fn(b.items) })),
    setExpiry: (name: string, msFromNow: number) => updateBox(name, (b) => ({ ...b, expiresAt: Date.now() + msFromNow })),
    unlock: (name: string) => setData((d) => ({ ...d, unlocked: [...new Set([...d.unlocked, name])] })),
    markCelebrated: (name: string) => setData((d) => ({ ...d, celebrated: [...d.celebrated, name] })),
    newCode: (name: string) => {
      const raw = Array.from({ length: 6 }, () => pick(CODE_CHARS.split(""))).join("");
      setData((d) => {
        const codes = Object.fromEntries(Object.entries(d.codes).filter(([, c]) => c.box !== name));
        return { ...d, codes: { ...codes, [raw]: { box: name, until: Date.now() + 10 * MIN } } };
      });
      return raw;
    },
    codeFor: (name: string) => Object.entries(data.codes).find(([, c]) => c.box === name && c.until > Date.now()),
    openCode: (raw: string): OpenResult => {
      const c = data.codes[raw.toUpperCase()];
      if (!c) return { ok: false, reason: "invalid" };
      if (c.until < Date.now() || !data.boxes[c.box]) return { ok: false, reason: "expired" };
      return { ok: true, box: c.box };
    },
  }), [data, updateBox]);
}

type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  const v = useStoreValue();
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const useStore = () => useContext(Ctx)!;

/* ---------- tiny hash router ---------- */
export function useRoute() {
  const [route, setRoute] = useState(() => location.hash.slice(1) || "/");
  useEffect(() => {
    const on = () => { setRoute(location.hash.slice(1) || "/"); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
export const go = (path: string) => { location.hash = path; };

export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q); const on = () => setM(mq.matches); mq.addEventListener("change", on); return () => mq.removeEventListener("change", on); }, [q]);
  return m;
}
