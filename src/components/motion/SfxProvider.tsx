import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SfxContext, type Sfx } from "./useSfx";
import type SoundEngineModule from "./SoundEngine";
import { toast } from "sonner";

// The sound engine and its sprite load only after someone turns sounds on.
// If its chunk can't load, the app stays silent instead of failing to render.
const SoundEngine = lazy(() =>
  import("./SoundEngine").catch(() => ({ default: SoundUnavailable })),
);

function SoundUnavailable({ onFail }: Parameters<typeof SoundEngineModule>[0]) {
  useEffect(onFail, [onFail]);
  return null;
}

const STORAGE_KEY = "box-sound";

function readSoundOn(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

export function SfxProvider({ children }: { children: ReactNode }) {
  const [soundOn, setSoundOn] = useState(readSoundOn);
  const player = useRef<((id: Sfx) => void) | null>(null);
  // Turning sounds on plays a chime once the sprite has loaded, so people hear what they enabled.
  const greet = useRef(false);

  const saveSoundOn = useCallback((next: boolean) => {
    setSoundOn(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleSound = useCallback(() => {
    greet.current = !soundOn;
    saveSoundOn(!soundOn);
  }, [soundOn, saveSoundOn]);

  const onFail = useCallback(() => {
    saveSoundOn(false);
    toast("Sounds couldn't load, so they're off.");
  }, [saveSoundOn]);

  const onReady = useCallback((play: ((id: Sfx) => void) | null) => {
    player.current = play;
    if (play && greet.current) {
      greet.current = false;
      play("chime");
    }
  }, []);

  const sfx = useCallback((id: Sfx) => player.current?.(id), []);
  const buzz = useCallback((ms: number) => {
    navigator.vibrate?.(ms);
  }, []);

  const value = useMemo(
    () => ({ soundOn, toggleSound, sfx, buzz }),
    [soundOn, toggleSound, sfx, buzz],
  );

  return (
    <SfxContext.Provider value={value}>
      {children}
      {soundOn && (
        <Suspense fallback={null}>
          <SoundEngine onReady={onReady} onFail={onFail} />
        </Suspense>
      )}
    </SfxContext.Provider>
  );
}
