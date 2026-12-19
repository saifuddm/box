# Box design playground

A clickable prototype of the Box redesign. Every screen is here, every button works, and everything runs on mock data in your browser. It isn't part of the deployed app and never talks to the Worker.

The design notes are in [docs/design/README.md](../../docs/design/README.md), and the plan for bringing this into the app is in [docs/design/port-plan.md](../../docs/design/port-plan.md).

## Run it

```bash
cd design/playground
npm ci
npm run dev     # http://localhost:5174
```

`npm run typecheck` and `npm run build` check it. It has its own `package.json`, so the app's lint, typecheck, and tests skip it.

## Pages

| Page | What it is |
|---|---|
| `/` (`index.html`) | The playground: the app in a resizable device frame, with controls for size, theme, sound, reduced motion, and scenarios such as "last hour" or "item arrives from iPhone" |
| `/app.html` | The app on its own, at full size |
| `/motion-lab.html` | The first Lottie and Motion experiments |
| `/playful.html` | The playful version, before the screens were combined |
| `/strip.html` | Every Lottie clip as a filmstrip, in both themes |

## Mock data

The store lives in `sessionStorage`, so a reload keeps your boxes and a new tab starts fresh. "Reset all mock data" in the panel restores the seed.

| Code | Result |
|---|---|
| `7UCQH3` | Opens `grocery-run`, a box with a few items |
| `P4RTY7` | Opens `party-plan`, locked with password `tacos2026` |
| `OLD123` | "That code has expired" |
| Anything else | "No box uses that code" |

`/b/old-notes` shows an expired box and `/b/does-not-exist` shows not found. The panel jumps to each of these.

## Files

- `src/play/shell.tsx`, `shell.css`: the playground frame and control panel. It talks to the app iframe with `postMessage`.
- `src/play/app.tsx`: hash routing between screens.
- `src/play/store.tsx`: the mock store that stands in for `src/lib/api.ts`.
- `src/play/screens.tsx`: home, open with a code, scan, locked, expired, not found, About, and Why.
- `src/play/box.tsx`: the box page, composer, handoff card, item cards, and reordering.
- `src/play/ui.tsx`, `bits.tsx`: header, ⌘K menu, toasts, sounds, code input, and footer.
- `src/playful/parts.tsx`: the Lottie mascot and its moods.
- `src/lottie/*.json`: five clips (float, drop, added, expired, loading) in light and dark.
- `public/box.svg`: the Box icon the clips are built from. `public/box-sounds.wav`: the sound sprite.

## Regenerate assets

The Lottie clips and sounds are generated, not drawn by hand. Both scripts live in the repository's [`scripts/`](../../scripts) folder, which the app's own `npm run lottie` and `npm run sounds` also use. They need Python 3; the Lottie one also needs `pip install lottie`.

```bash
npm run lottie   # rebuilds src/lottie/*.json from the app's public/box.svg
npm run sounds   # rebuilds public/box-sounds.wav
```
