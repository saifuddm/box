# AGENTS.md

This file provides guidance when working with code in this repository.

## Project Snapshot

Box is an ephemeral, no-account storage app for notes, links, images, and files across devices. Boxes stay unlisted with 128-bit random IDs, optional browser-stretched passwords, temporary 6-character pairing codes, and 24-hour auto-expiry.

## Stack

- **Worker & API:** Hono + TypeScript on Cloudflare Workers (`worker/`)
- **UI:** React 19 + Vite + Tailwind CSS 4 + Shadcn/ui served via Workers Static Assets (`src/`)
- **Database:** Cloudflare D1 SQLite (`migrations/`)
- **Object Storage:** Cloudflare R2 (`box-objects`) via 3-step presigned uploads (`aws4fetch` in production, HMAC-signed local R2 proxy in local Wrangler dev)
- **Bot Protection:** Cloudflare Turnstile (bypassable in local dev via `TURNSTILE_BYPASS=true` in `.dev.vars`)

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

## Key Directories

- `worker/` — Cloudflare Worker entry (`index.ts`), crypto helpers (`crypto.ts`), R2 presigning & local proxy (`storage.ts`), Turnstile/rate limits/sessions/HTML validation (`security.ts`), hourly cleanup (`cleanup.ts`), types & limits (`types.ts`)
- `migrations/` — D1 SQL migrations (`0001_initial.sql`)
- `src/pages/` — SPA routes (`HomePage`, `CreatePage`, `OpenCodePage`, `BoxPage`, `DemoPage`, `AboutPage`, `WhyPage`)
- `src/components/` — UI components, content cards (`TextContent`, `ImageContent`, `FileContent`), `PasswordDialog`, `PairingCodeButton`, `TurnstileWidget`, `ThemeProvider`
- `src/lib/` — API client (`api.ts`), browser PBKDF2-SHA256 (`crypto.ts`), Markdown HTML check (`markdown.ts`), quick-box name/password generators (`quick-box-names.ts`)
- `tests/` — Vitest unit tests (`worker-logic.test.ts`)
