# Porting the redesign into Box

Bring the playground into the real app in six pull requests, each shippable on its own: foundations, home, box page, new item features, the remaining screens, and polish. Most of the work is front end. Five features need new Worker endpoints and one migration: deleting a single item, editing a note (for checklists), forcing a new pairing code, link previews, and reordering. Everything in the playground ships, including sounds and the demo page.

The design itself is in [README.md](README.md). This plan maps each playground piece to the code that replaces it, lists the backend changes, and sets the checks each PR must pass. The playground stays in [`design/playground`](../../design/playground) as the reference until the last PR lands.

## What the playground fakes

The playground runs on an in-memory store ([`src/play/store.tsx`](../../design/playground/src/play/store.tsx)). Each fake needs a real counterpart:

| Playground behavior | Real counterpart | Exists today? |
|---|---|---|
| Create a box, random or named, optional password | `createBox` in `src/lib/api.ts`, `generateBoxName` and `deriveAuthKey` | Yes |
| Open a box with a pairing code | `resolvePairingCode` | Yes |
| Unlock a locked box | `unlockBox` and `PasswordDialog` logic | Yes |
| Add notes, links, files, images | `addTextItem`, `uploadFileToBox` (3-step presigned upload) | Yes |
| Show the box's pairing code | `createPairingCode` (reuses the unexpired code) | Yes |
| "New code" makes a fresh code | `POST /api/boxes/:id/pair` with a `force` flag | **No** |
| Delete one item | `DELETE /api/boxes/:id/items/:itemId` for ready items | **No.** Only pending uploads can be cancelled |
| Tick a checklist line | `PATCH /api/boxes/:id/items/:itemId` to replace a note's body | **No** |
| Link cards with title and image | The Worker fetches the page's Open Graph tags | **No** |
| Reorder items | A `position` column and an order endpoint | **No** |
| Delete the box | `deleteBox` | Yes |
| "Phone opened it" and "item arrives from iPhone" | Realtime events from the server | **No.** Out of scope, see Later |
| Mock QR scanner | `BarcodeDetector`, falling back to the code field | Browser API |

## Bundle budget

The app ships one 672 KB script today (207 KB gzipped). The playground's shared chunk, which holds lottie-web, Motion, and the rest, is about 520 KB (140 KB gzipped), so adding everything eagerly would roughly double the download. The rules:

- **Lottie loads lazily.** Only the home, unlock, expired, and drag-over views import it, through `React.lazy`.
- **Sounds load on first use**, after someone turns them on, and ship as a 20 to 30 KB `.ogg`/`.mp3` instead of the 90 KB WAV.
- **cmdk loads when ⌘K is first pressed.**
- Each PR reports the `npm run build` sizes before and after in its description. The first screen of the box page must not grow by more than 60 KB gzipped.

## PR 1: Foundations

Add the libraries and shared pieces, with no visible change yet.

- [ ] Add `motion`, `lottie-react`, `@number-flow/react`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `cmdk`, `canvas-confetti`, `use-sound`. `qrcode.react` is already installed.
- [ ] Switch body text to Geist Sans in `src/index.css`, and keep Geist Mono for box names, codes, and file sizes. Today every page sets `font-[family-name:var(--font-geist-mono)]` on its root, so this touches each page.
- [ ] Move the Lottie JSON to `src/assets/lottie/` and the generator scripts with it. Keep generating from `public/box.svg`.
- [ ] Create `src/components/motion/`: `Mascot.tsx` (moods: idle, over, drop, added, nervous, wilt), `CodeInput.tsx`, `NumberChip.tsx`, and a `useSfx` hook. They come from `src/playful/parts.tsx` and `src/play/ui.tsx` in the playground. Swap the playground's inline SVG icons for `lucide-react`, which the app already uses.
- [ ] Wrap the app in `MotionConfig reducedMotion="user"` in `src/App.tsx`.
- [ ] Add a site header (logo tile, ⌘K button, sound toggle, theme toggle) that replaces `MenuNav`. Keep `ThemeProvider` as the source of truth for the theme, and add the View Transitions reveal to `ThemeToggle`.

## PR 2: Home page and creating a box

Replace `HomePage` and fold `CreatePage` into it.

- [ ] Port the hero from `design/playground/src/play/screens.tsx` (`Home`): the rotating headline, New box, the inline options form, code entry, the trust row, the box preview, How it works, uses, and the footer.
- [ ] **New box** calls `createBox` with `generateBoxName()` and opens the box, as Quick Create does today.
- [ ] **The options form** reuses `CreatePage.handleSubmit`: name, optional password of at least `MIN_PASSWORD_LENGTH` characters, and `deriveAuthKey` in the browser. The playground's "Generate" button replaces Quick Create Protected. Keep today's behavior of saving the generated password as the box's first note, so the creator can't lose it.
- [ ] **Code entry** calls `resolvePairingCode` and maps its errors to the playground's messages: invalid, expired, and rate limited.
- [ ] Redirect `/create` to `/` with the options open, so old links keep working.
- [ ] Remove the floating `.box-bg` shapes and their keyframes from `src/index.css`.
- [ ] Keep `/demo`, and keep its link in the header menu. It moves onto the new box page in PR 3.

## PR 3: Box page layout

Rebuild `BoxPage` around the composer and the handoff card, using only existing endpoints.

- [ ] Header: the box name on its own line, a lock icon for password boxes, and chips with rolling numbers for time left, items, and storage. The time chip turns amber under an hour and red under ten minutes.
- [ ] Copy link and a "more" menu with New pairing code, All commands, and Delete box. Delete keeps today's `AlertDialog` confirmation and copy.
- [ ] **The composer replaces `InsertContentComponent` and the drawer.** It types, pastes, and attaches, then calls the existing `saveContent`. Typed text that's a single URL becomes a link item. Keep the HTML check from `containsHtmlElements`.
- [ ] Paste anywhere already works in `BoxPage`. Add drop anywhere, with the full-page target and the mascot holding its lid open.
- [ ] **Handoff card:** a QR code of the box URL plus `createPairingCode`'s code and countdown. Always visible at 641 px and wider; on phones, a button that grows into the card with a Motion `layoutId`. Request the code when the card first shows, not on page load.
- [ ] Item cards: when each item was added (the API already returns `createdAt`), copy, download for files and images, and new-item arrival springs with a fading ring. Show newest first by reversing on the client, so the API doesn't change.
- [ ] **Keep the demo by reusing the box page.** Split the box page into a view that takes its items and actions as props, and a `BoxPage` that wires them to the API. `DemoPage` then renders the same view with its four sample items in local state, as it does today, so changes stay in the browser tab. Hide the handoff card and pairing code in the demo, since there is no real box to open elsewhere. If this split turns out to cost more than a day, remove `/demo` and its menu link instead.
- [ ] Remove `PairingCodeButton` and the drawer components once nothing uses them.
- [ ] The box page doesn't animate its logo: no mascot in the header, and a still icon in the empty state.

## PR 4: Item features (backend and front end)

Each feature is a Worker route with a unit test in `tests/worker-logic.test.ts`, plus its UI.

- [ ] **Delete one item.** `DELETE /api/boxes/:id/items/:itemId` deletes a ready item, frees `bytes_used`, and removes its R2 object. It needs box access, like the other item routes. UI: the × button and swipe left, with an undo toast for five seconds before the request is sent.
- [ ] **Edit a note.** `PATCH /api/boxes/:id/items/:itemId` replaces a text item's body, with the same 64 KB limit and HTML check as creating one. UI: render `- [ ]` and `- [x]` lines as toggles (the playground's `NoteBody`), sent as a whole-body replace. The last write wins, which is acceptable for a 24-hour box.
- [ ] **Force a new pairing code.** Accept `{ "force": true }` on `POST /api/boxes/:id/pair` to expire the current code and make a new one, within the existing `PAIR_CREATES_PER_MIN` limit.
- [ ] **Link previews.** When a text item is a single URL, the Worker fetches the page with a 3-second timeout, a 256 KB cap, `https` only, and no private or loopback addresses. It reads `og:title`, `og:site_name`, and `og:image`. Migration `0002_link_meta.sql` adds a `link_meta` JSON column. The fetch runs in `waitUntil` so adding stays fast, and the card shows the bare URL until the preview arrives. Only the preview's text and image URL are stored; the browser loads the image itself. **This needs a security review before it merges** because the Worker fetches user-supplied URLs.
- [ ] **Reorder.** The same migration adds a `position` column, backfilled from `created_at`. New items get the top position, so the list stays newest first, and items are read `ORDER BY position`. `PUT /api/boxes/:id/order` takes the box's item IDs in their new order and rejects a list that doesn't match the box's items. UI: the dnd-kit handle, which also works from the keyboard.

## PR 5: Open, locked, expired, not found, About, Why

- [ ] `/open` uses the large `CodeInput`, plus **Scan a QR code** through `BarcodeDetector` (Chrome, Edge, and Android). Hide the scan button where the API is missing, including Safari, instead of shipping a scanning library.
- [ ] The locked screen replaces the `PasswordDialog` modal: a full screen with the shake on a wrong password and the lid-to-check clip on success. The "remember for 24 hours" box keeps its current behavior.
- [ ] The expired and not-found states in `BoxPage` become their own screens, with the wilt clip on expired.
- [ ] Restyle About and Why to match. Their copy can stay.

## PR 6: Delight and polish

- [ ] The ⌘K menu with Go to, this box's actions, and Preferences. Load cmdk lazily.
- [ ] Sounds: the four playground sounds ship, behind an opt-in toggle saved in `localStorage`, using the compressed sprite. They stay off until someone turns them on, so nobody gets an unexpected noise.
- [ ] Confetti on a box's first item, once per box per device.
- [ ] Phone vibrations on add, delete, and a successful code.
- [ ] Update the README screenshots and demo GIF.

## Checks for every PR

- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` pass, as CI runs them.
- Screenshots of each changed screen at 390, 820, and 1440 px in both themes, compared against the playground.
- Keyboard pass: every action reachable by Tab, visible focus rings, Escape closes menus and dialogs, and reordering works from the keyboard.
- Reduced motion on: no movement beyond fades, Lottie on its first frame, no confetti.
- Bundle size before and after, in the PR description.

## Later: realtime

The playground's "Phone opened it" and "Item arrives from iPhone" buttons show what a live box would feel like. Making them real needs a server push, most naturally a Durable Object per box with WebSockets. `resolvePairingCode` would announce the new device, and adding an item would broadcast it. This is a separate project and not part of this port.

## Decisions

- **The demo page stays**, rebuilt on the new box page. If that turns out to be hard, remove it instead.
- **Reordering ships**, with a `position` column and an order endpoint.
- **Link previews ship**, fetched by the Worker, after a security review.
- **Sounds ship**, off until someone turns them on.
