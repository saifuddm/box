import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SfxContext, type Sfx } from "./useSfx";

// The sound engine and its sprite load only after someone turns sounds on.
const SoundEngine = lazy(() => import("./SoundEngine"));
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

  const toggleSound = useCallback(() => {
    const next = !soundOn;
    greet.current = next;
    setSoundOn(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
    } catch {
      // ignore storage errors
    }
  }, [soundOn]);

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
          <SoundEngine onReady={onReady} />
        </Suspense>
      )}
    </SfxContext.Provider>
  );
}
