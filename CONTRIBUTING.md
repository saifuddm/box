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

Write commit messages as a short imperative summary, such as "Add paste upload support".

## Releasing

Maintainers cut releases from `main`:

1. Update `version` in `package.json` following [semantic versioning](https://semver.org), and run `npm install` to update `package-lock.json`.
2. Commit the change as "Release vX.Y.Z" and merge it to `main`.
3. Tag the commit and push the tag:

   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

The [Release](.github/workflows/release.yml) workflow checks that the tag matches `package.json`, runs the full check suite, and publishes a GitHub release with generated notes and the built web app attached. Production deploys separately on every push to `main`.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
