# Contributing to Box

Thanks for helping. Box is a small project, so the process is light.

## Before you start

For a bug, open an [issue](https://github.com/saifuddm/boxjelly/issues/new/choose) with steps to reproduce it. For a new feature or a large change, open an issue first so we can agree on the approach before you write code. Small fixes such as typos can go straight to a pull request.

Report security problems privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Setting up

Follow [Local development](README.md#local-development) in the README. You need Node.js 24 or newer; no Cloudflare account is required.

## Making a change

1. Fork the repository and create a branch from `main`.
2. Keep the change focused on one thing.
3. If you change the database schema, add a new numbered file in `migrations/` instead of editing an existing one.
4. Add or update tests in `tests/` when you change Worker logic.
5. Run the same checks CI runs:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

6. Open a pull request against `main` and describe what changed and why. Include screenshots for UI changes.

Write commit messages and pull request titles as [Conventional Commits](https://www.conventionalcommits.org): a type, an optional scope, and a short imperative summary, such as `feat(upload): add paste upload support`. The type decides the next release:

| Commit | Release |
|---|---|
| `fix:` or `perf:` | patch, such as 2.1.2 → 2.1.3 |
| `feat:` | minor, such as 2.1.2 → 2.2.0 |
| `!` after the type, such as `feat!:`, or a `BREAKING CHANGE:` footer | major, such as 2.1.2 → 3.0.0 |
| `docs:`, `chore:`, `refactor:`, `test:`, `ci:`, `build:`, `style:` | no release |

Squash-merge pull requests so the pull request title becomes the commit on `main`.

## Releasing

The [Build & Deploy](.github/workflows/deploy.yml) workflow keeps a release pull request open on the `release/next` branch. On every push to `main`, it reads the Conventional Commits since the last `v*` tag and updates that pull request with the next version in `package.json` and a new section in [CHANGELOG.md](CHANGELOG.md).

Merge the release pull request when you want to release. The workflow then tags the version, publishes a GitHub release with the changelog section and the built web app attached, and deploys it to Cloudflare with the version as the Worker version's tag.

To preview the next release from your checkout, run `node scripts/release.ts --dry-run`.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
