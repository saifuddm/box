<p align="center">
  <a href="https://box.saifuddm.work">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.png" />
      <img src="docs/media/banner-light.png" alt="Boxjelly: drop it in, open it anywhere, gone in 24 hours. No account, QR or 6-character code, optional password, self-host free on Cloudflare." width="900" />
    </picture>
  </a>
</p>

<p align="center">Move notes, links, photos, and files between any two devices. No account, and every box deletes itself after 24 hours.</p>

<p align="center">
  <a href="https://box.saifuddm.work"><strong>Try it live</strong></a> ·
  <a href="https://box.saifuddm.work/demo">Demo</a> ·
  <a href="docs/self-hosting.md">Self-host</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="docs/media/demo.gif" alt="Creating a box, adding a Markdown grocery list and a photo, with the QR code and pairing code ready for another device" width="900" />
</p>

**Without Boxjelly:**
- You email yourself a PDF, then sign in to your email on a library computer to print it.
- AirDrop stops at the edge of Apple's world, so your iPhone can't hand a photo to a Windows laptop.
- A grocery list for the afternoon ends up in a group chat forever.

**With Boxjelly:**
- Make a box, drop the PDF in, and open it on the library computer with a 6-character code. Nothing to sign out of.
- Any device with a browser can open a box by link, QR code, or pairing code.
- The list is shared for the afternoon, then the whole box deletes itself.

## What you get

- **Notes and links:** Markdown with checklists, a format bar, and one-click copy.
- **Photos, files, and sketches:** up to 25 items and 50 MB per box, uploaded straight from the browser to storage.
- **Open it anywhere:** scan the QR code, or type a pairing code that expires in 10 minutes.
- **Gone in 24 hours:** boxes expire on their own, or you can delete one any time.
- **Small touches:** light and dark themes, a ⌘K command menu, optional sounds, and installing to your home screen.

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

## Who can see my box?

Anyone with its link or a live pairing code. Links use unlisted 128-bit random IDs that nobody can guess, and pairing-code lookups are rate limited. For anything personal, add a password: your browser stretches it before sending, so the server never sees it, and a pairing code still asks for it.

A password controls who can open a box; it does not encrypt what's inside. Don't put anything in a box you wouldn't store with a cloud provider.

## Run your own

Boxjelly is one Cloudflare Worker and fits in the free tier. To try it locally, no Cloudflare account needed:

```bash
git clone https://github.com/saifuddm/boxjelly.git && cd boxjelly
npm install && cp .dev.vars.example .dev.vars
npm run db:migrate:local && npm run dev
```

## Docs

- **Learn:** [How it works](docs/how-it-works.md), from presigned uploads to password stretching
- **Guides:** [Self-hosting on Cloudflare](docs/self-hosting.md), [Local development](CONTRIBUTING.md#setting-up)
- **Reference:** [Limits](worker/types.ts), [Releases](CONTRIBUTING.md#releasing), [Changelog](CHANGELOG.md)

## Contributing

Bug reports, ideas, and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and report security problems privately as described in [SECURITY.md](SECURITY.md).

[MIT](LICENSE) © Murtaza Saifuddin
