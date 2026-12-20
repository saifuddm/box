# Security policy

Box stores other people's data, so security reports are a priority.

## Reporting a vulnerability

**Do not open a public issue.** Report it privately through [GitHub security advisories](https://github.com/saifuddm/boxjelly/security/advisories/new).

Include what you found, how to reproduce it, and what an attacker could do with it. You should hear back within a week. Once a fix ships, the advisory will be published with credit to you unless you prefer to stay anonymous.

## Supported versions

Only the latest release and the live site at https://box.saifuddm.work receive security fixes.

## Scope

In scope: the Worker API, the web app, password and session handling, pairing codes, upload and download URL signing, and expiry and cleanup.

Out of scope: rate-limit tuning, denial of service by volume, and problems that need physical access to an unlocked device.
