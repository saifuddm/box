# AGENTS.md

This file provides guidance when working with code in this repository.

## Project Snapshot

Boxjelly (formerly Box) is an ephemeral, no-account storage app for notes, links, images, and files across devices. Boxes stay unlisted with 128-bit random IDs, optional browser-stretched passwords, temporary 6-character pairing codes, and 24-hour auto-expiry.

## Stack

- **Worker & API:** Hono + TypeScript on Cloudflare Workers (`worker/`)
- **UI:** React 19 + Vite + Tailwind CSS 4 + Shadcn/ui served via Workers Static Assets (`src/`)
- **Database:** Cloudflare D1 SQLite (`migrations/`)
- **Object Storage:** Cloudflare R2 (`box-objects`) via 3-step presigned uploads (`aws4fetch` in production, HMAC-signed local R2 proxy in local Wrangler dev)

## Commands

```bash
npm run db:migrate:local   # Apply D1 migrations locally
npm run dev                # Build UI and start Wrangler on port 8787
npm run build              # Build Vite SPA to dist/client
npm run typecheck          # Type-check client, Worker, and Vite config
npm run lint               # ESLint
npm test                   # Vitest unit tests
npm run deploy             # Build and deploy Worker + Static Assets
```

## Commits and Releases

- Write every commit message and pull request title as a Conventional Commit, such as `feat(box): add pull to refresh` or `fix: keep note saves on refresh`. Use `feat` for new behavior, `fix` for bug fixes, `perf` for speedups, add `!` for breaking changes, and use `docs`, `chore`, `refactor`, `test`, `ci`, `build`, or `style` for changes that should not release.
- Never edit `version` in `package.json` or `CHANGELOG.md` by hand; the Build & Deploy workflow bumps both in the `release/next` pull request (`scripts/release.ts`), and merging that pull request releases.

## Key Directories

- `worker/` — Cloudflare Worker entry (`index.ts`), crypto helpers (`crypto.ts`), R2 presigning & local proxy (`storage.ts`), rate limits/sessions/HTML validation (`security.ts`), hourly cleanup (`cleanup.ts`), types & limits (`types.ts`)
- `migrations/` — D1 SQL migrations (`0001_initial.sql`)
- `src/pages/` — SPA routes (`HomePage`, `CreatePage`, `OpenCodePage`, `BoxPage`, `DemoPage`, `AboutPage`, `WhyPage`)
- `src/components/` — UI components, content cards (`TextContent`, `ImageContent`, `FileContent`), `PasswordDialog`, `PairingCodeButton`, `ThemeProvider`
- `src/lib/` — API client (`api.ts`), browser PBKDF2-SHA256 (`crypto.ts`), Markdown HTML check (`markdown.ts`), quick-box name/password generators (`quick-box-names.ts`)
- `tests/` — Vitest unit tests (`worker-logic.test.ts`)
