# How Boxjelly works

Boxjelly is one Cloudflare Worker that serves both the API and the web app.

| Part | Technology |
| --- | --- |
| API | [Hono](https://hono.dev) on Cloudflare Workers (`worker/`) |
| Web app | React 19, Vite, Tailwind CSS 4, and shadcn/ui, served as Workers Static Assets (`src/`) |
| Metadata | Cloudflare D1 (SQLite), schema in `migrations/` |
| Files | Cloudflare R2, written with presigned URLs |

## Uploads skip the Worker

Uploads follow three steps: the browser **reserves** space through the API, **PUTs** the file directly to R2 with a short-lived presigned URL, then **commits** the item. The Worker never streams file bytes in production, and the reservation step enforces per-box and global quotas before any upload starts.

In local development, when `R2_ACCOUNT_ID` is unset, uploads and downloads go through short-lived HMAC-signed proxy URLs on the local Worker instead. They follow the same reserve, PUT, and commit steps.

## Passwords never reach the server

Box passwords are stretched in the browser with PBKDF2-SHA256 (600,000 iterations), and the server peppers the result again before storing it. A password controls who can open a box; it does not encrypt the box's contents.

## Sessions and limits

Sessions use opaque `HttpOnly`, `SameSite=Lax` cookies stored as SHA-256 hashes in D1. Creating boxes, uploads, password attempts, and pairing-code lookups are rate limited. Boxes expire after 24 hours, and an hourly cron job deletes expired boxes and their files. See [`worker/types.ts`](../worker/types.ts) for every limit.
