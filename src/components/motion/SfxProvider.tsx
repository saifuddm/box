import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import spriteUrl from "@/assets/sounds/box-sounds.mp3?url";
import { SfxContext, type Sfx } from "./useSfx";
import { toast } from "sonner";

// Start and length of each sound in the sprite, in ms, as printed by `npm run sounds`.
const SPRITE: Record<Sfx, [number, number]> = {
  pop: [0, 120],
  swish: [170, 220],
  chime: [440, 460],
  tick: [950, 30],
};

const STORAGE_KEY = "box-sound";

function readSoundOn(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

// Safari, and every browser on iOS, starts Web Audio only from inside a tap or key press.
// So the context is created and resumed from those events, and the sprite loads only
// after someone turns sounds on.
let audio: { ctx: AudioContext; out: GainNode } | null = null;
let sprite: Promise<AudioBuffer> | null = null;

function unlockAudio() {
  if (!audio) {
    const ctx = new AudioContext();
    const out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(ctx.destination);
    audio = { ctx, out };
  }
  // iOS also suspends the context ("interrupted") after a call or a trip to the background.
  if (audio.ctx.state !== "running") audio.ctx.resume().catch(() => {});
  return audio;
}

function loadSprite(ctx: AudioContext) {
  sprite ??= fetch(spriteUrl)
    .then((res) => {
      if (!res.ok) throw new Error(`Sound sprite returned ${res.status}`);
      return res.arrayBuffer();
    })
    .then((data) => ctx.decodeAudioData(data))
    .catch((error: unknown) => {
      sprite = null;
      throw error;
    });
  return sprite;
}

export function SfxProvider({ children }: { children: ReactNode }) {
  const [soundOn, setSoundOn] = useState(readSoundOn);
  const on = useRef(soundOn);
  const buffer = useRef<AudioBuffer | null>(null);

  const saveSoundOn = useCallback((next: boolean) => {
    on.current = next;
    setSoundOn(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
    } catch {
      // ignore storage errors
    }
  }, []);

  const play = useCallback((id: Sfx) => {
    const { ctx, out } = unlockAudio();
    // While the context is locked, a sound started now would play late, on the next tap.
    if (ctx.state !== "running" && !navigator.userActivation?.isActive) return;
    if (!buffer.current) return;
    const [start, length] = SPRITE[id];
    const source = ctx.createBufferSource();
    source.buffer = buffer.current;
    source.connect(out);
    source.start(0, start / 1000, length / 1000);
  }, []);

  const load = useCallback(
    (greet: boolean) => {
      const { ctx } = unlockAudio();
      loadSprite(ctx).then(
        (decoded) => {
          buffer.current = decoded;
          // Turning sounds on plays a chime, so people hear what they enabled.
          if (greet) play("chime");
        },
        () => {
          saveSoundOn(false);
          toast("Sounds couldn't load, so they're off.");
        },
      );
    },
    [play, saveSoundOn],
  );

  const toggleSound = useCallback(() => {
    if (!soundOn) load(true);
    saveSoundOn(!soundOn);
  }, [soundOn, load, saveSoundOn]);

  // With sounds already on from an earlier visit, the first tap or key press unlocks audio.
  // Later taps resume it after iOS interrupts it.
  useEffect(() => {
    if (!soundOn) return;
    const events = ["touchend", "click", "keydown"] as const;
    const onGesture = () => load(false);
    for (const e of events) document.addEventListener(e, onGesture, true);
    return () => {
      for (const e of events) document.removeEventListener(e, onGesture, true);
    };
  }, [soundOn, load]);

  const sfx = useCallback(
    (id: Sfx) => {
      if (on.current) play(id);
    },
    [play],
  );
  const buzz = useCallback((ms: number) => {
    navigator.vibrate?.(ms);
  }, []);

  const value = useMemo(
    () => ({ soundOn, toggleSound, sfx, buzz }),
    [soundOn, toggleSound, sfx, buzz],
  );

  return <SfxContext.Provider value={value}>{children}</SfxContext.Provider>;
}
