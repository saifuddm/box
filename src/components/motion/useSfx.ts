import { createContext, useContext } from "react";

export type Sfx = "pop" | "swish" | "chime" | "tick";

export interface SfxValue {
  /** Whether someone turned sounds on. Off by default and saved per device. */
  soundOn: boolean;
  toggleSound: () => void;
  /** Plays a sound if sounds are on; does nothing otherwise. */
  sfx: (id: Sfx) => void;
  /** A short phone vibration, where the browser supports it. */
  buzz: (ms: number) => void;
}

export const SfxContext = createContext<SfxValue>({
  soundOn: false,
  toggleSound: () => {},
  sfx: () => {},
  buzz: () => {},
});

export const useSfx = () => useContext(SfxContext);
