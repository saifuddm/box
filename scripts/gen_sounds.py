"""Synthesize Box's UI sounds into one WAV sprite and print the sprite map (ms).

Usage: npm run sounds, which also compresses the WAV to src/assets/sounds/box-sounds.mp3 with ffmpeg.
Copy the printed map into SPRITE in src/components/motion/SoundEngine.tsx if timings change."""
import json, math, struct, sys, wave
R = 44100
def env(t, d, a=0.005):
    return min(1, t / a) * max(0, 1 - t / d) ** 2
def tone(freqs, d, vol=0.35, glide=0.0):
    out = []
    for n in range(int(R * d)):
        t = n / R
        s = sum(math.sin(2 * math.pi * f * (1 + glide * t / d) * t) for f in freqs) / len(freqs)
        out.append(s * env(t, d) * vol)
    return out
def noise_sweep(d, vol=0.18):
    import random
    random.seed(4)
    out, lp = [], 0.0
    for n in range(int(R * d)):
        t = n / R
        k = 0.05 + 0.5 * (1 - t / d)      # low-pass opens then closes: a soft swish
        lp += k * (random.uniform(-1, 1) - lp)
        out.append(lp * vol * 3 * math.sin(math.pi * t / d))
    return out
clips = {
    "pop": tone([660, 990], 0.12, glide=0.6),
    "swish": noise_sweep(0.22),
    "chime": tone([880], 0.14, 0.3) + tone([1320, 1760], 0.32, 0.25),
    "tick": tone([1800], 0.03, 0.2),
}
gap = [0.0] * int(R * 0.05)
data, sprite, pos = [], {}, 0
for name, c in clips.items():
    sprite[name] = [round(pos / R * 1000), round(len(c) / R * 1000)]
    data += c + gap
    pos = len(data)
with wave.open(sys.argv[1], "w") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(R)
    w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32767)) for s in data))
print(json.dumps(sprite))
