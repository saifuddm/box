import boxSvg from "../../public/box.svg?raw";

const STORAGE_KEY = "box-celebrated";
/** Every part of the Boxjelly mark as one path, for a confetti shape in a single color. */
const BOX_PATH = [...boxSvg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join(" ");

function celebrated(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** A one-way tag for a box. A box ID is its access link, so the raw ID never goes into storage. */
async function tag(boxKey: string): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`box-celebrated:${boxKey}`),
  );
  return Array.from(new Uint8Array(hash).slice(0, 12), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Confetti from `from` for a box's first item, once per box on this device. Resolves to whether this was the first time.
 *  Reduced motion skips the confetti but still counts as celebrated. */
export async function celebrateFirstItem(
  boxKey: string,
  from: Element | null,
  theme: "light" | "dark",
): Promise<boolean> {
  let id: string;
  try {
    id = await tag(boxKey);
  } catch {
    return false; // No Web Crypto: skip the celebration rather than store the ID.
  }
  const seen = celebrated();
  if (seen.includes(id)) return false;
  try {
    // Boxes last a day, so the last 50 are plenty to remember.
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...seen, id].slice(-50)));
  } catch {
    // Without storage it may celebrate again on another visit, which is harmless.
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return true;

  const r = from?.getBoundingClientRect();
  const origin = r
    ? {
        x: (r.left + r.width / 2) / innerWidth,
        y: (r.top + r.height / 2) / innerHeight,
      }
    : { x: 0.5, y: 0.3 };
  const colors =
    theme === "light"
      ? ["#8839ef", "#fe640b", "#40a02b", "#04a5e5", "#ea76cb"]
      : ["#c6a0f6", "#f5a97f", "#a6da95", "#91d7e3", "#f5bde6"];
  // canvas-confetti loads only when there's something to celebrate.
  void import("canvas-confetti")
    .then(({ default: confetti }) => {
      const box = confetti.shapeFromPath({ path: BOX_PATH });
      const common = { origin, colors, disableForReducedMotion: true };
      void confetti({
        ...common,
        particleCount: 36,
        spread: 70,
        startVelocity: 32,
        shapes: [box],
        scalar: 1.6,
        ticks: 140,
      });
      void confetti({
        ...common,
        particleCount: 50,
        spread: 100,
        startVelocity: 26,
        ticks: 120,
      });
    })
    .catch(() => {});
  return true;
}
