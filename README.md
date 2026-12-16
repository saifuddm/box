# Box

Ephemeral, no-account storage for notes, links, images, and files across devices — rebuilt as a single TypeScript **Cloudflare Worker** (Hono API + React/Vite static assets), **D1** for metadata, **R2** for files, and **Turnstile** for bot protection.

## Features

- **Markdown notes & links** with HTML stripping and one-click clipboard copy
- **Direct-to-R2 image & file uploads** (up to 50 MB and 25 items per box)
- **Browser-stretched optional passwords** (PBKDF2-SHA256 at 600,000 iterations in Web Crypto + peppered HMAC-SHA256 on the Worker)
- **Opaque session cookies** (`HttpOnly`, `SameSite=Lax`) stored as SHA-256 hashes in D1
- **Unlisted by default** with 128-bit random URLs, QR codes, and temporary 6-character **Pairing Codes** (`/open`) instead of public name search
- **Automatic 24-hour expiry**, immediate deletion, hourly Cron cleanup, and a hard **5 GB global ceiling** to stay inside Cloudflare's free tier
- **Static `/demo` sandbox** and Catppuccin Latte / Macchiato light & dark themes

## Local Development (Wrangler)

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

Open `http://localhost:8787`.

- Local D1 and R2 are emulated by Wrangler (`.wrangler/state/`).
- In local dev (when `R2_ACCOUNT_ID` is unset), uploads and downloads use short-lived HMAC-signed local proxy URLs backed by Miniflare R2, exercising the exact same 3-step `reserve -> PUT -> commit` protocol as production.
- For fast React HMR while developing UI, run `npm run dev:worker` in one terminal and `npm run dev:ui` in another.

### Scripts

```bash
npm run dev              # Build UI and run local Wrangler (port 8787, cron testable)
npm run dev:worker       # Run Wrangler Worker only
npm run dev:ui           # Run Vite HMR dev server proxying /api to :8787
npm run build            # Build React/Vite SPA to dist/client
npm run db:migrate:local # Apply D1 SQL migrations locally
npm run db:migrate:remote# Apply D1 SQL migrations to production D1
npm run typecheck        # Type-check client, Worker, and config
npm run lint             # ESLint
npm test                 # Vitest unit tests
npm run deploy           # Build and deploy to Cloudflare Workers
```

## Production Setup (Cloudflare Free Tier)

1. Create a Cloudflare account and enable **R2** (requires a payment method on file; the app enforces a 5 GB ceiling in code well under the 10 GB-month free tier).
2. Create the D1 database and R2 bucket:
   ```bash
   npx wrangler d1 create box-db
   npx wrangler r2 bucket create box-objects
   ```
   Put the returned `database_id` into `wrangler.jsonc`.
3. Add a **1-day expiration lifecycle rule** (and 1-day incomplete multipart upload abort rule) on `box-objects` as a safety backstop behind the hourly Cron Trigger.
4. Create a Turnstile widget and put its site key into `wrangler.jsonc` (`vars.TURNSTILE_SITE_KEY`).
5. Create an R2 API token (`Object Read & Write` scoped to `box-objects`) and set Worker secrets:
   ```bash
   npx wrangler secret put SERVER_PEPPER
   npx wrangler secret put TURNSTILE_SECRET_KEY
   npx wrangler secret put R2_ACCOUNT_ID
   npx wrangler secret put R2_ACCESS_KEY_ID
   npx wrangler secret put R2_SECRET_ACCESS_KEY
   ```
6. Apply migrations and deploy:
   ```bash
   npm run db:migrate:remote
   npm run deploy
   ```
