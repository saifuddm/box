# Box webhooks

A box can send each new note, image, or file to one HTTPS URL, such as a Slack incoming webhook or your own server, until the box expires. The webhook shows on the box page next to the handoff card, so everyone who opens the box can see where its notes are going and remove the webhook. Nothing is built yet. This document and the [clickable mockup](webhooks-mockup.html) settle the design.

Webhooks fit Box's short lifetime: a subscription dies with its box after 24 hours. That suits same-day workflows, like sending notes from a phone to a team channel, more than lasting automation.

![Sending: the panel lists recent sends, and each note shows "Sent to webhook"](screenshots/webhook-sending.png)

## How it works

1. Someone with access to the box enters an HTTPS URL and presses **Add webhook**.
2. Box checks the URL with the same rules link previews use in `worker/link-preview.ts`: HTTPS on the default port, no credentials or local hostnames, and every DNS answer a public address. It checks again before each send, because DNS can change.
3. Box shows a signing secret once. The receiver uses it to check that requests come from Box.
4. When an item is added, Box posts it to the URL in the background with `waitUntil`, the same way `scheduleLinkPreview` runs after a note is created.

![Just added: the signing secret shows once](screenshots/webhook-just-added.png)

## What Box sends

Requests follow [Standard Webhooks](https://www.standardwebhooks.com/), so receivers can verify them with existing libraries. Each one carries `webhook-id`, `webhook-timestamp`, and `webhook-signature` (HMAC-SHA256 of `id.timestamp.body` with the secret).

```json
{
  "type": "item.created",
  "timestamp": "2026-12-20T14:03:11Z",
  "data": {
    "boxName": "grocery-run",
    "item": {
      "id": "q3v9XbKp1aZt",
      "kind": "text",
      "body": "Pick up lemons and basil before 6pm",
      "createdAt": 1797775391000
    }
  }
}
```

Images and files carry `filename`, `mimeType`, `sizeBytes`, and a presigned download URL that expires after a few minutes instead of a `body`. Box never sends the file bytes. Item updates and deletions can become `item.updated` and `item.deleted` later; the first version sends only `item.created`.

## Failures pause the webhook

Box tries each send once, with a 5 second timeout. After 3 failures in a row it pauses the webhook, and the header chip turns red. Notes added while it is paused are never sent. **Resume** turns it back on for new notes.

![Failing: paused after 3 failed sends](screenshots/webhook-failing.png)

Retries would need Cloudflare Queues, a new binding. That can come later if dropped notes turn out to matter.

## Risks

- **Anyone with access can send the box's notes elsewhere.** A box link or pairing code is enough to add a webhook. That's why the webhook sits on the page itself, with a chip in the header, rather than inside the ••• menu, and why anyone can remove it.
- **Box makes requests to URLs that users choose.** Webhooks use the link preview address checks above, and Cloudflare also refuses private targets at the edge.
- **Sending could be abused.** Allow one webhook per box and count sends against the existing `rate_limits` table.

## Data

A new migration adds a table that cleanup removes along with its box:

```sql
CREATE TABLE webhooks (
  id TEXT PRIMARY KEY,
  box_id TEXT NOT NULL UNIQUE REFERENCES boxes (id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  paused INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
```

Box stores the secret itself, not a hash, because it signs every request with it. Recent sends can live in a small `webhook_deliveries` table holding only status, timing, and item ID, trimmed to the last 10 per webhook.

## API

- `PUT /api/boxes/:id/webhook` with `{ url }` creates or replaces the webhook and returns the secret once.
- `GET /api/boxes/:id/webhook` returns the URL, paused state, and recent sends, never the secret.
- `DELETE /api/boxes/:id/webhook` removes it.
- `POST /api/boxes/:id/webhook/test` sends a `webhook.test` event.
- `POST /api/boxes/:id/webhook/resume` clears the failure count.

All of them need the same access as reading the box (`hasBoxAccess`).

## Open questions

- **Sidebar or ••• menu?** The mockup puts the panel in the sidebar so nobody misses it. The menu would keep the page cleaner for the many boxes that never use a webhook.
- **Retries?** See the failures section above.
- **A feed instead, or as well?** A read-only RSS/JSON Feed URL or a live stream (Server-Sent Events) at `/api/boxes/:id/feed?token=…` needs no receiving server and works in Zapier, IFTTT, and RSS readers.
- **Should hidden items (`hide_content`) send their content?** It only controls display today.
