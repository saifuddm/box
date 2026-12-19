import { useEffect } from "react";
import useSound from "use-sound";
import spriteUrl from "@/assets/sounds/box-sounds.mp3?url";
import type { Sfx } from "./useSfx";

// Start and length of each sound in the sprite, in ms, as printed by `npm run sounds`.
const SPRITE: Record<Sfx, [number, number]> = {
  pop: [0, 120],
  swish: [170, 220],
  chime: [440, 460],
  tick: [950, 30],
};

/** Loads the sound sprite and hands back a player once it is ready. Mounted only while sounds are on. */
export default function SoundEngine({
  onReady,
}: {
  onReady: (play: ((id: Sfx) => void) | null) => void;
  onFail: () => void;
}) {
  const [play, { sound }] = useSound(spriteUrl, {
    sprite: SPRITE,
    volume: 0.5,
  });

  useEffect(() => {
    if (!sound) return;
    onReady((id) => play({ id }));
    return () => onReady(null);
  }, [sound, play, onReady]);

  return null;
}
