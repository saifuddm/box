import { useEffect, useRef, useState, type PointerEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  Loader2,
  PencilLine,
  Settings2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { useSfx } from "@/components/motion/useSfx";
import { writeSketch, type Point, type Stroke } from "@/lib/sketch-file";
import { cn } from "@/lib/utils";

// The paper and inks follow the theme, and a sketch saves on the paper it was drawn on. The colors are the theme's
// card and text colors from index.css.
const INK_NAMES = ["Ink", "Red", "Blue", "Green"];
const PALETTES = {
  light: {
    paper: "#ffffff",
    hint: "#6c6f85",
    sweep: "#8839ef",
    inks: ["#1e1e2e", "#d20f39", "#1e66f5", "#40a02b"],
  },
  dark: {
    paper: "#363a4f",
    hint: "#a5adcb",
    sweep: "#c6a0f6",
    inks: ["#cad3f5", "#ed8796", "#8aadf4", "#a6da95"],
  },
};
type Palette = (typeof PALETTES)["light"];
const SIZES = [
  { name: "Fine", value: 2 },
  { name: "Medium", value: 4 },
  { name: "Thick", value: 9 },
];
const ERASER = 6;
// The paper moves in 24 px ticks, and a tap on an arrow moves it three ticks.
const TICK = 24;
const STEP = 72;
const DEG = Math.PI / 180;

/**
 * Tilt shading: leaning the pen lower than `angle` (degrees from the screen) widens the line, like shading with a
 * pencil's side. Apple Pencil held for writing sits at about 50–60°, so the default leaves handwriting alone.
 */
type TiltSetting = { on: boolean; angle: number };
const TILT_KEY = "box-sketch-tilt";
const TILT_DEFAULT: TiltSetting = { on: true, angle: 52 };

function loadTilt(): TiltSetting {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(TILT_KEY) ?? "null");
    if (
      v &&
      typeof v === "object" &&
      "on" in v &&
      "angle" in v &&
      typeof v.on === "boolean" &&
      typeof v.angle === "number"
    )
      return { on: v.on, angle: v.angle };
  } catch {
    // ignore storage errors
  }
  return TILT_DEFAULT;
}

function altitude(e: globalThis.PointerEvent) {
  if (typeof e.altitudeAngle === "number") return e.altitudeAngle;
  const x = Math.tan((e.tiltX * Math.PI) / 180);
  const y = Math.tan((e.tiltY * Math.PI) / 180);
  const r = Math.hypot(x, y);
  return r === 0 ? Math.PI / 2 : Math.atan(1 / r);
}

/** Line width for one sample. Only a pen varies it: pressure thins or thickens it, and leaning the pen widens it. */
function widthAt(
  e: globalThis.PointerEvent,
  size: number,
  tilt: TiltSetting,
  pressure = e.pressure,
) {
  if (e.pointerType !== "pen") return size;
  const below = tilt.angle * DEG;
  const lean = tilt.on ? Math.max(0, (below - altitude(e)) / below) : 0;
  return size * (0.3 + 1.4 * Math.max(pressure, 0.05)) * (1 + 3 * lean);
}

function drawSegment(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  a: Point,
  b: Point,
  palette: Palette,
  /** Paints the segment in this color instead, such as the eraser's sweep. */
  color?: string,
) {
  const erase = stroke.ink === null && !color;
  ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
  ctx.strokeStyle = ctx.fillStyle =
    color ?? (erase ? "#000" : palette.inks[stroke.ink!]);
  if (a === b) {
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.lineCap = "round";
  ctx.lineWidth = (a.w + b.w) / 2;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  palette: Palette,
) {
  const [first, ...rest] = stroke.points;
  drawSegment(ctx, stroke, first, first, palette);
  let prev = first;
  for (const p of rest) {
    drawSegment(ctx, stroke, prev, p, palette);
    prev = p;
  }
}

/**
 * A canvas's 2D context, scaled so drawing uses CSS pixels in paper coordinates: the canvas covers the screen, and
 * `scroll` is how far down the paper it shows.
 */
function context(canvas: HTMLCanvasElement | null, scroll = 0) {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return null;
  const dpr = canvas.width / canvas.clientWidth || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, -scroll * dpr);
  return ctx;
}

function wipe(ctx: CanvasRenderingContext2D | null) {
  if (!ctx) return;
  ctx.save();
  ctx.resetTransform();
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

function redrawAll(
  canvas: HTMLCanvasElement | null,
  strokes: Stroke[],
  palette: Palette,
  scroll: number,
) {
  const ctx = context(canvas, scroll);
  if (!ctx) return;
  wipe(ctx);
  for (const s of strokes) drawStroke(ctx, s, palette);
}

/**
 * A full-screen drawing surface that saves as a PNG. Apple Pencil pressure and tilt shape the line, hovering shows
 * the brush, and once a pen has touched the canvas fingers no longer draw, so a resting palm leaves no marks.
 */
export default function SketchDialog({
  initial,
  onSave,
  onClose,
}: {
  /** The strokes of a saved sketch to edit. Without them the paper starts blank. */
  initial?: Stroke[];
  /** Adds or replaces the sketch in the box and returns whether it was saved. */
  onSave: (file: File) => Promise<boolean>;
  onClose: () => void;
}) {
  // Radix mounts the dialog's content a render after this component, so the area arrives as state, not a ref.
  const [area, setArea] = useState<HTMLDivElement | null>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const ahead = useRef<HTMLCanvasElement>(null);
  // While the eraser is down, the area it covers shows as a tint here, and is erased from the ink when it lifts.
  const sweep = useRef<HTMLCanvasElement>(null);
  const sweepFade = useRef<number | undefined>(undefined);
  const hover = useRef<HTMLDivElement>(null);
  const strokes = useRef<Stroke[]>(initial ?? []);
  // Whether an edited sketch differs from what was saved, so Save has something to save.
  const [changed, setChanged] = useState(false);
  // How far down the paper the screen shows. The paper has no end: moving down past the drawing is new paper.
  const scroll = useRef(0);
  const [atTop, setAtTop] = useState(true);
  const { sfx } = useSfx();
  const lastTick = useRef(0);
  // The animation frame moving the paper, from a tap's glide or a held arrow.
  const motion = useRef({ frame: 0, hold: 0, held: false });
  const active = useRef<{ id: number; stroke: Stroke; rect: DOMRect } | null>(
    null,
  );
  const penSeen = useRef(false);
  const [count, setCount] = useState(initial?.length ?? 0);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [color, setColor] = useState(0);
  const palette = PALETTES[useTheme().resolvedTheme];
  const [size, setSize] = useState(SIZES[1].value);
  const [saving, setSaving] = useState(false);
  const [tilt, setTiltState] = useState(loadTilt);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The pen's latest angle, shown in settings so the threshold can be set against how the user really holds it.
  const [penAngle, setPenAngle] = useState<number | null>(null);
  const setTilt = (next: TiltSetting) => {
    setTiltState(next);
    try {
      localStorage.setItem(TILT_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const redraw = () =>
    redrawAll(ink.current, strokes.current, palette, scroll.current);

  // The canvases match the area in device pixels, and redraw from the strokes when it resizes, such as on rotation.
  useEffect(() => {
    const el = area;
    if (!el) return;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      for (const c of [ink.current, ahead.current, sweep.current]) {
        if (!c) continue;
        c.width = Math.round(el.clientWidth * dpr);
        c.height = Math.round(el.clientHeight * dpr);
      }
      redrawAll(ink.current, strokes.current, palette, scroll.current);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    // touch-action stops scrolling, but Safari still starts its magnifier and text selection from touches unless
    // they're cancelled. Cancelling touch events leaves pointer events alone.
    const block = (e: TouchEvent) => e.preventDefault();
    el.addEventListener("touchstart", block, { passive: false });
    el.addEventListener("touchmove", block, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("touchstart", block);
      el.removeEventListener("touchmove", block);
    };
  }, [area, palette]);

  const point = (
    e: globalThis.PointerEvent,
    rect: DOMRect,
    w: number,
  ): Point => ({
    x: e.clientX - rect.left,
    y: e.clientY - rect.top + scroll.current,
    w,
  });
  const brush = (e: globalThis.PointerEvent, pressure?: number) =>
    tool === "eraser" ? size * ERASER : widthAt(e, size, tilt, pressure);

  const showHover = (e: globalThis.PointerEvent | null) => {
    const el = hover.current;
    if (!el) return;
    if (!e) {
      el.style.opacity = "0";
      return;
    }
    if (!area) return;
    const rect = area.getBoundingClientRect();
    // A hovering pen reports no pressure, so the preview shows the width at a medium press.
    const d = Math.max(brush(e, 0.5), 6);
    el.style.opacity = "1";
    el.style.width = el.style.height = `${d}px`;
    el.style.transform = `translate(${e.clientX - rect.left - d / 2}px, ${e.clientY - rect.top - d / 2}px)`;
  };

  const clearSweep = () => {
    window.clearTimeout(sweepFade.current);
    const el = sweep.current;
    wipe(context(el));
    if (el) el.style.opacity = "";
  };

  const clearAhead = () => {
    wipe(context(ahead.current));
  };

  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    const pen = e.pointerType === "pen";
    if (e.pointerType === "touch" && penSeen.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (active.current) {
      // A palm that landed before the pen started a stroke. The pen wins and the palm's stroke goes.
      if (!(pen && active.current.stroke.touch)) return;
      strokes.current = strokes.current.filter(
        (s) => s !== active.current!.stroke,
      );
      redraw();
      clearSweep();
    }
    if (pen) penSeen.current = true;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    // The eraser's ring stays on the tip while it erases; the pen's goes, since the ink shows where it is.
    showHover(tool === "eraser" ? e.nativeEvent : null);
    const rect = e.currentTarget.getBoundingClientRect();
    const first = point(e.nativeEvent, rect, brush(e.nativeEvent));
    const stroke: Stroke = {
      ink: tool === "eraser" ? null : color,
      points: [first],
      touch: e.pointerType === "touch",
    };
    strokes.current.push(stroke);
    active.current = { id: e.pointerId, stroke, rect };
    setCount(strokes.current.length);
    setChanged(true);
    if (stroke.ink === null) {
      clearSweep();
      const ctx = context(sweep.current, scroll.current);
      if (ctx) drawSegment(ctx, stroke, first, first, palette, palette.sweep);
      return;
    }
    const ctx = context(ink.current, scroll.current);
    if (ctx) drawSegment(ctx, stroke, first, first, palette);
  };

  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (settingsOpen && e.pointerType === "pen")
      setPenAngle(Math.round(altitude(e.nativeEvent) / DEG));
    const now = active.current;
    if (!now || now.id !== e.pointerId) {
      if (e.pointerType !== "touch" && e.buttons === 0)
        showHover(e.nativeEvent);
      return;
    }
    const erasing = now.stroke.ink === null;
    if (erasing) showHover(e.nativeEvent);
    const ctx = context(erasing ? sweep.current : ink.current, scroll.current);
    if (!ctx) return;
    // A pen reports up to 240 samples a second, more than the screen shows. Drawing all of them keeps fast curves
    // round instead of turning them into straight segments.
    const samples = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const { points } = now.stroke;
    for (const s of samples.length ? samples : [e.nativeEvent]) {
      const p = point(s, now.rect, brush(s));
      drawSegment(
        ctx,
        now.stroke,
        points[points.length - 1],
        p,
        palette,
        erasing ? palette.sweep : undefined,
      );
      points.push(p);
    }
    // Where Safari predicts the pen is going, drawn on a layer that's wiped each move, so the line keeps up with the tip.
    clearAhead();
    const predicted = e.nativeEvent.getPredictedEvents?.() ?? [];
    const next = context(ahead.current, scroll.current);
    if (!next || now.stroke.ink === null || !predicted.length) return;
    let prev = points[points.length - 1];
    for (const s of predicted) {
      const p = point(s, now.rect, prev.w);
      drawSegment(next, now.stroke, prev, p, palette);
      prev = p;
    }
  };

  const up = (e: PointerEvent<HTMLCanvasElement>) => {
    const now = active.current;
    if (now?.id !== e.pointerId) return;
    active.current = null;
    clearAhead();
    if (now.stroke.ink === null) {
      const ctx = context(ink.current, scroll.current);
      if (ctx) drawStroke(ctx, now.stroke, palette);
      // The tint fades out over what was just erased.
      const el = sweep.current;
      if (el) {
        el.style.opacity = "0";
        sweepFade.current = window.setTimeout(clearSweep, 200);
      }
      if (e.pointerType !== "touch" && e.type === "pointerup")
        showHover(e.nativeEvent);
    }
    setCount(strokes.current.length);
  };

  // Moves the paper so the screen shows from y down, ticking as each 24 px passes. `now` is the frame or event
  // time, which spaces the ticks out when the paper moves fast.
  const moveTo = (y: number, now: number) => {
    const next = Math.max(0, y);
    if (Math.floor(next / TICK) !== Math.floor(scroll.current / TICK)) {
      if (now - lastTick.current > 40) {
        lastTick.current = now;
        sfx("tick");
      }
    }
    scroll.current = next;
    redraw();
    setAtTop(next === 0);
    return next;
  };

  const stopMotion = () => {
    const m = motion.current;
    cancelAnimationFrame(m.frame);
    window.clearTimeout(m.hold);
    m.frame = m.hold = 0;
  };

  // A tap glides one step and lands on a tick with a thunk.
  const step = (dir: 1 | -1) => {
    stopMotion();
    const from = scroll.current;
    const to = Math.max(0, Math.round((from + dir * STEP) / TICK) * TICK);
    let start = -1;
    const glide = (t: number) => {
      if (start < 0) start = t;
      const k = Math.min(1, (t - start) / 160);
      moveTo(from + (to - from) * (1 - (1 - k) ** 3), t);
      if (k < 1) motion.current.frame = requestAnimationFrame(glide);
      else sfx("pop");
    };
    motion.current.frame = requestAnimationFrame(glide);
  };

  // Holding an arrow keeps the paper moving, faster the longer it's held, until the top or until it's let go.
  const press = (dir: 1 | -1) => {
    if (active.current) return;
    stopMotion();
    const m = motion.current;
    m.held = false;
    m.hold = window.setTimeout(() => {
      m.held = true;
      let start = -1;
      let last = 0;
      const run = (t: number) => {
        if (start < 0) start = last = t;
        const speed = Math.min(1400, 300 + (t - start) * 1.2);
        const y = moveTo(scroll.current + (dir * speed * (t - last)) / 1000, t);
        last = t;
        if (dir < 0 && y === 0) {
          stopMotion();
          sfx("pop");
          return;
        }
        m.frame = requestAnimationFrame(run);
      };
      m.frame = requestAnimationFrame(run);
    }, 280);
  };

  const release = (dir: 1 | -1, now: number) => {
    const m = motion.current;
    if (!m.hold && !m.frame) return;
    const held = m.held;
    stopMotion();
    if (!held) return step(dir);
    moveTo(Math.round(scroll.current / TICK) * TICK, now);
    sfx("pop");
  };

  useEffect(() => stopMotion, []);

  const undo = () => {
    if (active.current) return;
    if (!strokes.current.pop()) return;
    redraw();
    setCount(strokes.current.length);
    setChanged(true);
  };

  const clear = () => {
    if (active.current) return;
    strokes.current = [];
    redraw();
    setCount(0);
    setChanged(true);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const close = () => {
    if (saving) return;
    if (
      initial
        ? changed && !window.confirm("Discard your changes?")
        : strokes.current.length && !window.confirm("Discard this sketch?")
    )
      return;
    onClose();
  };

  // The image is cropped to what was drawn, with a margin, on the theme's paper.
  const save = async () => {
    const canvas = ink.current;
    if (!canvas || !strokes.current.length || saving) return;
    const pad = 16;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of strokes.current) {
      if (s.ink === null) continue;
      for (const p of s.points) {
        left = Math.min(left, p.x - p.w / 2);
        top = Math.min(top, p.y - p.w / 2);
        right = Math.max(right, p.x + p.w / 2);
        bottom = Math.max(bottom, p.y + p.w / 2);
      }
    }
    if (left === Infinity) return;
    // The drawing can run several screens down the paper, so it's drawn again at full size rather than copied
    // from the screen. Safari refuses canvases over about 16 million pixels, so very long sketches save smaller.
    left = Math.max(0, left - pad);
    top = Math.max(0, top - pad);
    const w = Math.min(canvas.clientWidth, right + pad) - left;
    const h = bottom + pad - top;
    const scale = Math.min(
      canvas.width / canvas.clientWidth || 1,
      Math.sqrt(16e6 / (w * h)),
    );
    const layer = document.createElement("canvas");
    layer.width = Math.ceil(w * scale);
    layer.height = Math.ceil(h * scale);
    const lctx = layer.getContext("2d")!;
    lctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
    for (const s of strokes.current) drawStroke(lctx, s, palette);
    // Erasing cuts through the ink layer, which then sits on the paper.
    const out = document.createElement("canvas");
    out.width = layer.width;
    out.height = layer.height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(layer, 0, 0);
    const blob = await new Promise<Blob | null>((r) =>
      out.toBlob(r, "image/png"),
    );
    if (!blob) return;
    setSaving(true);
    // The strokes are kept where they sit in the picture, so the drawing reopens at the top of the paper.
    const moved = strokes.current.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p, x: p.x - left, y: p.y - top })),
    }));
    const ok = await onSave(
      new File([await writeSketch(blob, moved)], "Sketch.png", {
        type: "image/png",
      }),
    );
    setSaving(false);
    if (ok) onClose();
  };

  const empty = count === 0;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Content
          className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none"
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (!settingsOpen) return;
            e.preventDefault();
            setSettingsOpen(false);
          }}
        >
          <Dialog.Title className="sr-only">Sketch</Dialog.Title>
          <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
            <button
              type="button"
              className="btn ic"
              aria-label="Close"
              onClick={close}
            >
              <X className="size-4" />
            </button>
            {/* On phones the tools take their own row under the actions. */}
            <div className="order-last flex w-full items-center justify-between gap-2 sm:order-none sm:w-auto sm:justify-start">
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label="Tool"
              >
                <button
                  type="button"
                  className={cn("btn ic", tool === "pen" && "on")}
                  aria-label="Pen"
                  aria-pressed={tool === "pen"}
                  onClick={() => setTool("pen")}
                >
                  <PencilLine className="size-4" />
                </button>
                <button
                  type="button"
                  className={cn("btn ic", tool === "eraser" && "on")}
                  aria-label="Eraser"
                  aria-pressed={tool === "eraser"}
                  onClick={() => setTool("eraser")}
                >
                  <Eraser className="size-4" />
                </button>
              </div>
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label="Color"
              >
                {palette.inks.map((value, i) => (
                  <button
                    key={INK_NAMES[i]}
                    type="button"
                    className={cn(
                      "ib",
                      tool === "pen" &&
                        color === i &&
                        "shadow-[0_0_0_2px_var(--mauve)]",
                    )}
                    aria-label={INK_NAMES[i]}
                    aria-pressed={tool === "pen" && color === i}
                    onClick={() => {
                      setColor(i);
                      setTool("pen");
                    }}
                  >
                    <span
                      className="size-4 rounded-full"
                      style={{ background: value }}
                    />
                  </button>
                ))}
              </div>
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label="Size"
              >
                {SIZES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className={cn(
                      "ib",
                      size === s.value && "shadow-[0_0_0_2px_var(--mauve)]",
                    )}
                    aria-label={s.name}
                    aria-pressed={size === s.value}
                    onClick={() => setSize(s.value)}
                  >
                    <span
                      className="rounded-full bg-text"
                      style={{ width: s.value + 2, height: s.value + 2 }}
                    />
                  </button>
                ))}
              </div>
            </div>
            <span className="flex-1" />
            {([-1, 1] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                className="btn ic touch-none"
                aria-label={
                  dir < 0 ? "Move up the paper" : "Move down the paper"
                }
                title={
                  dir < 0
                    ? "Tap to move up, hold to keep going"
                    : "Tap for more paper, hold to keep going"
                }
                disabled={dir < 0 && atTop}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  press(dir);
                }}
                onPointerUp={(e) => release(dir, e.timeStamp)}
                onPointerCancel={stopMotion}
                // Keyboard presses arrive as clicks with no pointer behind them.
                onClick={(e) => e.detail === 0 && step(dir)}
              >
                {dir < 0 ? (
                  <ChevronUp className="size-4" />
                ) : (
                  <ChevronDown className="size-4" />
                )}
              </button>
            ))}
            <SketchSettings
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              tilt={tilt}
              onTilt={setTilt}
              penAngle={penAngle}
            />
            <button
              type="button"
              className="btn ic"
              aria-label="Undo"
              disabled={empty}
              onClick={undo}
            >
              <Undo2 className="size-4" />
            </button>
            <button
              type="button"
              className="btn ic"
              aria-label="Clear"
              disabled={empty}
              onClick={clear}
            >
              <Trash2 className="size-4" />
            </button>
            <button
              type="button"
              className="btn pri"
              disabled={empty || saving || (initial && !changed)}
              onClick={() => void save()}
            >
              {saving ? (
                <Loader2 className="size-4 motion-safe:animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              {initial ? "Save" : "Add"}
            </button>
          </div>
          <div
            ref={setArea}
            style={{ background: palette.paper }}
            className="relative m-3 flex-1 touch-none overflow-hidden rounded-2xl shadow-[0_0_0_1px_var(--line)] select-none [-webkit-touch-callout:none]"
          >
            <canvas
              ref={ink}
              className={cn(
                "absolute inset-0 size-full",
                tool === "eraser" ? "cursor-cell" : "cursor-crosshair",
              )}
              aria-label="Drawing area"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onPointerLeave={() => showHover(null)}
            />
            <canvas
              ref={ahead}
              className="pointer-events-none absolute inset-0 size-full"
            />
            <canvas
              ref={sweep}
              className="pointer-events-none absolute inset-0 size-full opacity-30 transition-opacity duration-200 motion-reduce:transition-none"
            />
            <div
              ref={hover}
              className={cn(
                "pointer-events-none absolute top-0 left-0 rounded-full opacity-0 transition-opacity duration-150 motion-reduce:transition-none",
                tool === "eraser" ? "border-2 border-dotted" : "border",
              )}
              style={{
                borderColor:
                  tool === "eraser" ? palette.hint : palette.inks[color],
              }}
            />
            {empty && (
              <p
                className="pointer-events-none absolute inset-0 grid place-items-center text-sm"
                style={{ color: palette.hint }}
              >
                Draw with Apple Pencil, a finger, or a mouse
              </p>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The gear button and its panel: settings people set once, kept off the toolbar and saved on this device. */
function SketchSettings({
  open,
  onOpenChange,
  tilt,
  onTilt,
  penAngle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tilt: TiltSetting;
  onTilt: (tilt: TiltSetting) => void;
  penAngle: number | null;
}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: globalThis.PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, onOpenChange]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className={cn("btn ic", open && "on")}
        aria-label="Sketch settings"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <Settings2 className="size-4" />
      </button>
      {open && (
        <div
          role="group"
          aria-label="Sketch settings"
          className="absolute top-[46px] right-0 z-30 grid w-[260px] gap-3 rounded-xl bg-surface p-3.5 text-sm shadow-[0_0_0_1px_var(--line),0_14px_30px_-10px_rgb(0_0_0/.3)]"
        >
          <label className="flex items-center justify-between gap-3 font-medium">
            Tilt shading
            <input
              type="checkbox"
              checked={tilt.on}
              onChange={(e) => onTilt({ ...tilt, on: e.target.checked })}
            />
          </label>
          <label className={cn("grid gap-1.5", !tilt.on && "opacity-45")}>
            <span className="flex justify-between">
              Shade below
              <span className="font-mono tabular-nums">{tilt.angle}°</span>
            </span>
            <input
              type="range"
              min={20}
              max={80}
              step={1}
              value={tilt.angle}
              disabled={!tilt.on}
              className="accent-[var(--mauve)]"
              onChange={(e) =>
                onTilt({ ...tilt, angle: Number(e.target.value) })
              }
            />
          </label>
          <p className="muted text-xs leading-snug">
            Leaning Apple Pencil lower than this widens the line, like shading
            with a pencil's side.{" "}
            {penAngle === null
              ? "Hover the pen over the paper to see its angle."
              : `Your pen is at ${penAngle}°.`}
          </p>
        </div>
      )}
    </div>
  );
}
