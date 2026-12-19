# Box redesign

Box is getting a cleaner, friendlier interface. The home page now explains the product and lets people start in one tap. The box page is built around adding things and handing them to another device. Small animations confirm what just happened. Every screen exists as a clickable prototype in [`design/playground`](../../design/playground), wired to mock data, and [port-plan.md](port-plan.md) lays out how to bring it into the real app.

This document covers what changes and why, the screens, the motion rules, and the assets. Nothing in the deployed app has changed yet.

![The playground: controls on the left, the app in a device frame on the right](screenshots/playground.png)

## Why change it

A review of the current app at phone, tablet, and desktop widths found that Box works, but hides its best features:

- **The home page never says what Box does.** "Welcome to Box" and one line of text are all a visitor gets. On desktop, most of the first screen is empty.
- **Creating a box asks a question first.** There are three equal buttons: Create Box, Quick Create, and Quick Create Protected.
- **The box page leads with Delete.** On a phone, four unlabeled icon buttons cut the box name down to "/g…". The first and loudest of them is a red Delete.
- **Adding takes three steps.** You tap +, then choose between text, image, and file sections in a full-screen drawer. Dropping a file onto the page does nothing.
- **Handoff, the reason Box exists, hides behind a key icon.** The pairing code opens in a dialog, and there's no QR code.
- **The whole app uses a monospace font**, which slows down reading anything longer than a box name.

| Today | Redesign |
|---|---|
| ![Home today](../media/home-light.png) | ![Home redesign](screenshots/home-desktop.png) |
| ![Box page today](../media/box-light.png) | ![Box page redesign](screenshots/box-desktop.png) |

## The screens

### Home: start in one tap

The headline says what Box does, and its noun rolls through note, link, photo, and file once, then stops. **New box** creates a box with a random name straight away. **Name it, add a password** opens an inline form that replaces the separate create page. People holding the second device can type a pairing code right on the home page, or scan a QR code. Four promises sit under the buttons: no account, unlisted link, optional password, deleted after 24 hours. "How it works" and real uses from the Why page fill the rest of the page.

The mascot, Box's own icon brought to life, appears only on the home page. It leans toward the cursor, squishes when poked, and its lid turns into a check when a box is created.

| Phone | Code entry on /open |
|---|---|
| ![Home on a phone](screenshots/home-phone.png) | ![A wrong code shakes the cells and explains why](screenshots/open-code-phone.png) |

### Box page: add, find, hand off

The box name gets its own line, with chips for time left, item count, and storage. The numbers roll when they change, and the time chip turns amber in the last hour. A composer at the top takes typing, pasting, attaching, and files dropped anywhere on the page. It replaces the + button and its drawer.

Items are cards that show when they were added, with copy, download, and delete. Checklists in notes can be ticked. Cards reorder by their ⠿ handle and delete with a swipe left. Delete moves into a "more" menu with a confirmation. The page itself doesn't animate its logo.

Handoff is always visible on tablet and desktop: a real QR code of the box link next to the pairing code and its countdown. On a phone it's one labeled button that grows into the same card.

| Phone | Phone, handoff open | Dark, last hour |
|---|---|---|
| ![Box page on a phone](screenshots/box-phone.png) | ![Handoff card on a phone](screenshots/box-phone-handoff.png) | ![Dark theme in the last hour](screenshots/box-dark-last-hour.png) |

| Dragging a file over the page | ⌘K command menu |
|---|---|
| ![Drop target with the mascot holding its lid open](screenshots/drag-over.png) | ![Command menu](screenshots/command-menu.png) |

### Locked, expired, not found, and scanning

A locked box asks for its password on its own screen; a wrong one shakes the form. An expired box shows the mascot drifting away and offers a new box. A link to a box that doesn't exist explains why that can happen. The QR scanner in the prototype is a mock that "finds" the example box.

| Locked | Expired | Scanning |
|---|---|---|
| ![Wrong password](screenshots/locked-phone.png) | ![Expired box](screenshots/expired-phone.png) | ![Mock QR scanner](screenshots/scan-phone.png) |

## Motion rules

Animation in Box confirms an action or shows that something changed. It never loops for decoration, except the home page mascot.

- **The mascot moves only on the home page**, plus three moments that stand apart from the box page: the drag-over target, the unlock check, and the expired screen.
- **Durations are 150 to 500 ms**, with springs for things that arrive and ease-out for things that leave.
- **Everything respects the reduced-motion setting.** Motion's `MotionConfig reducedMotion="user"` covers the interface, Lottie clips don't autoplay, and confetti is skipped.
- **Sounds are off until someone turns them on**, and phone vibrations are a few milliseconds long.

| Library | Used for |
|---|---|
| [Motion](https://motion.dev) | Springs, layout animation, swipe to delete, the handoff card growing in place |
| [Lottie](https://airbnb.io/lottie) via `lottie-react` | The mascot clips |
| [NumberFlow](https://number-flow.barvian.me) | Rolling digits in the time, item, storage, and code countdown chips |
| [dnd-kit](https://dndkit.com) | Reordering items, including from the keyboard |
| [cmdk](https://cmdk.paco.me) | The ⌘K command menu |
| [canvas-confetti](https://github.com/catdad/canvas-confetti) | Box-shaped confetti on a box's first item and on a successful handoff |
| [use-sound](https://github.com/joshwcomeau/use-sound) | Four short UI sounds |
| View Transitions (browser) | The theme switch spreading out in a circle |

## Assets

The five mascot clips are generated from the icon's own vector paths in `public/box.svg`, so the mascot always matches the icon. The generator splits the icon into its lid, sides, and four tentacles, then uses Lottie's shape morphing: the tentacles wave by morphing their outlines, the lid morphs into a check mark, and expired tentacles wilt. Each clip is 15 to 26 KB, about 5 KB gzipped, in light and dark versions.

![Every mascot clip, frame by frame](screenshots/lottie-clips.png)

The four UI sounds are synthesized by a script rather than taken from a sound library, so there is no licensing to track. See the [playground README](../../design/playground/README.md) for how to regenerate both.
