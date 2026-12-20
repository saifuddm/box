<p align="center">
  <a href="https://box.saifuddm.work">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.png" />
      <img src="docs/media/banner-light.png" alt="Boxjelly: drop it in, open it anywhere, gone in 24 hours. No account, QR or 6-character code, optional password, self-host free on Cloudflare." width="900" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://box.saifuddm.work"><strong>Try it live</strong></a> ·
  <a href="https://box.saifuddm.work/demo">See the demo</a> ·
  <a href="#self-hosting">Self-host</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://github.com/saifuddm/boxjelly/actions/workflows/deploy.yml"><img alt="Build" src="https://github.com/saifuddm/boxjelly/actions/workflows/deploy.yml/badge.svg" /></a>
  <a href="https://github.com/saifuddm/boxjelly/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/saifuddm/boxjelly" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/saifuddm/boxjelly" /></a>
</p>

<p align="center">
  <img src="docs/media/demo.gif" alt="Creating a box, adding a Markdown grocery list and a photo, with the QR code and pairing code ready for another device" width="900" />
</p>

---

Boxjelly moves things between your devices without an account. Make a box, drop in notes, links, photos, or files, and open it on your phone or any computer with a link, a QR code, or a 6-character code. Like its namesake, it drifts off on its own: every box deletes itself after 24 hours.

## Good for

- Getting a PDF from your phone onto a library or hotel computer.
- Sharing a grocery list with family for the afternoon.
- Handing a file to a coworker without email or a shared drive.

## Features

<table>
  <tr>
    <td width="50%"><strong>Notes and links</strong><br />Markdown with checklists, a format bar, and one-click copy to the clipboard.</td>
    <td width="50%"><strong>Photos, files, and sketches</strong><br />Up to 50 MB each and 25 items per box, uploaded straight from the browser to object storage.</td>
  </tr>
  <tr>
    <td><strong>Open it anywhere</strong><br />Scan the QR code or type a 6-character pairing code that expires in 10 minutes.</td>
    <td><strong>Private by default</strong><br />Boxes live at unlisted 128-bit random URLs. Optional passwords are stretched in the browser with PBKDF2-SHA256 (600,000 iterations) and peppered again on the server, which never sees the raw password.</td>
  </tr>
  <tr>
    <td><strong>Gone in 24 hours</strong><br />Boxes expire on their own, backed by an hourly cleanup job, or delete one any time.</td>
    <td><strong>Free to self-host</strong><br />One Cloudflare Worker. A hard 5 GB storage ceiling keeps it inside Cloudflare's free R2 allowance.</td>
  </tr>
</table>

Plus light and dark themes (Catppuccin Latte and Macchiato), a ⌘K command menu, optional sounds, installing to your home screen, and a static `/demo` sandbox.

## Screenshots

Screenshots follow your GitHub theme.

<table>
  <tr>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/media/home-dark.png" />
        <img src="docs/media/home-light.png" alt="Boxjelly home page" />
      </picture>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/media/box-dark.png" />
        <img src="docs/media/box-light.png" alt="A box holding a photo and a Markdown checklist, with its expiry countdown, storage usage, and the QR code and pairing code for another device" />
      </picture>
    </td>
    <td width="33%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/media/pair-dark.png" />
        <img src="docs/media/pair-light.png" alt="Typing the box's pairing code on another device to open it" />
      </picture>
    </td>
  </tr>
  <tr>
    <td align="center">Start a box in one click</td>
    <td align="center">Notes, photos, and files in one place</td>
    <td align="center">Open it anywhere with a pairing code</td>
  </tr>
</table>

## How it works

Boxjelly is one Cloudflare Worker that serves both the API and the web app.

| Part | Technology |
| --- | --- |
| API | [Hono](https://hono.dev) on Cloudflare Workers (`worker/`) |
| Web app | React 19, Vite, Tailwind CSS 4, and shadcn/ui, served as Workers Static Assets (`src/`) |
| Metadata | Cloudflare D1 (SQLite), schema in `migrations/` |
| Files | Cloudflare R2, written with presigned URLs |

Uploads follow three steps: the browser **reserves** space through the API, **PUTs** the file directly to R2 with a short-lived presigned URL, then **commits** the item. The Worker never streams file bytes in production, and the reservation step enforces per-box and global quotas before any upload starts.

Sessions use opaque `HttpOnly`, `SameSite=Lax` cookies stored as SHA-256 hashes in D1. Creating boxes, uploads, password attempts, and pairing-code lookups are rate limited. See [`worker/types.ts`](worker/types.ts) for every limit.

## Local development

You need Node.js 24 or newer. Wrangler emulates D1 and R2 locally, so you do not need a Cloudflare account.

```bash
git clone https://github.com/saifuddm/boxjelly.git
cd boxjelly
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

Open http://localhost:8787.

When `R2_ACCOUNT_ID` is unset, uploads and downloads go through short-lived HMAC-signed proxy URLs on the local Worker. They follow the same reserve, PUT, and commit steps as production. For hot reloading while working on the UI, run `npm run dev:worker` and `npm run dev:ui` in two terminals.

| Command | What it does |
| --- | --- |
| `npm run dev` | Build the UI and start Wrangler on port 8787 with cron testing enabled |
| `npm run dev:worker` | Start only the Worker |
| `npm run dev:ui` | Start the Vite dev server, proxying `/api` to port 8787 |
| `npm run build` | Build the web app into `dist/client` |
| `npm run typecheck` | Type-check the web app, Worker, and config |
| `npm run lint` | Run ESLint |
| `npm test` | Run the Vitest unit tests |
| `npm run db:migrate:local` | Apply D1 migrations to the local database |
| `npm run db:migrate:remote` | Apply D1 migrations to the production database |
| `npm run deploy` | Build and deploy to Cloudflare |

## Self-hosting

Boxjelly runs on Cloudflare's free tier. R2 requires a payment method on file, but the 5 GB ceiling keeps usage well under the free 10 GB-month allowance.

1. Create the database and bucket:

   ```bash
   npx wrangler d1 create box-db
   npx wrangler r2 bucket create box-objects
   ```

2. Replace `database_id` in [`wrangler.jsonc`](wrangler.jsonc) with the ID the first command printed.
3. On the `box-objects` bucket, add a lifecycle rule that deletes objects after 1 day and aborts incomplete multipart uploads after 1 day. This backs up the hourly cleanup job.
4. Create an R2 API token with **Object Read & Write** access to `box-objects`, then set the Worker secrets. `SERVER_PEPPER` should be 32 random bytes, for example from `openssl rand -base64 32`.

   ```bash
   npx wrangler secret put SERVER_PEPPER
   npx wrangler secret put R2_ACCOUNT_ID
   npx wrangler secret put R2_ACCESS_KEY_ID
   npx wrangler secret put R2_SECRET_ACCESS_KEY
   ```

5. Apply migrations and deploy:

   ```bash
   npm run db:migrate:remote
   npm run deploy
   ```

`wrangler.jsonc` sets `workers_dev` to `false`, so add a [custom domain or route](https://developers.cloudflare.com/workers/configuration/routing/) to reach your Worker, or set it to `true` to use a `workers.dev` URL.

### Deploying from GitHub Actions

The [Build & Deploy](.github/workflows/deploy.yml) workflow checks every pull request and deploys every push to `main`, applying D1 migrations first, so the API token needs **D1 Edit** as well as Workers permissions. In a fork, create a `production` environment with a `CLOUDFLARE_API_TOKEN` secret and a `CLOUDFLARE_ACCOUNT_ID` variable, and change the `github.repository` checks on the release and deploy jobs to your repository. The release job pushes version bumps to `main` with a write [deploy key](https://docs.github.com/authentication/connecting-to-github-with-ssh/managing-deploy-keys) stored in a `RELEASE_DEPLOY_KEY` secret, so a ruleset that protects `main` must let deploy keys bypass it.

## Releases

Releases follow [semantic versioning](https://semver.org) and happen on their own: merging a `feat:` or `fix:` [Conventional Commit](https://www.conventionalcommits.org) to `main` bumps the version, updates [CHANGELOG.md](CHANGELOG.md), publishes a [GitHub release](https://github.com/saifuddm/boxjelly/releases), and deploys it. See [CONTRIBUTING.md](CONTRIBUTING.md#releasing) for the rules.

## Contributing

Bug reports, ideas, and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Murtaza Saifuddin
