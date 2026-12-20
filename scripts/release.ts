// Two steps, run by the Build & Deploy workflow on every push to main:
//
// - When package.json holds a version with no tag yet, a release pull request was
//   just merged: write that version's CHANGELOG.md section as the release notes
//   and output `publish=<version>`, so the workflow tags and releases it.
// - Otherwise, bump the version from the Conventional Commits merged since the
//   last v* tag, update package.json, package-lock.json, and CHANGELOG.md, write
//   the release notes, and output `next=<version>`, so the workflow opens or
//   updates the release pull request. Outputs nothing when no commit releases.
//
//   node scripts/release.ts --dry-run       print the next release without writing
//   node scripts/release.ts <notes-file>    run the step above
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type Bump = "major" | "minor" | "patch";

export interface Commit {
  sha: string;
  subject: string;
  body: string;
}

export interface Change {
  type: string;
  scope?: string;
  description: string;
  breaking: boolean;
  sha: string;
}

const HEADER = /^(\w+)(?:\(([^)]+)\))?(!)?: (.+)$/;

const SECTIONS: [type: string, title: string][] = [
  ["feat", "Features"],
  ["fix", "Fixes"],
  ["perf", "Performance"],
];

/** The commit's Conventional Commit header, or null when it has none, such as a merge commit. */
export function parseCommit(commit: Commit): Change | null {
  const match = HEADER.exec(commit.subject.trim());
  if (!match) return null;
  return {
    type: match[1].toLowerCase(),
    scope: match[2],
    description: match[4],
    breaking: Boolean(match[3]) || /^BREAKING[ -]CHANGE:/m.test(commit.body),
    sha: commit.sha,
  };
}

/** Breaking changes bump major, feat bumps minor, fix and perf bump patch; anything else releases nothing. */
export function releaseBump(changes: Change[]): Bump | null {
  if (changes.some((change) => change.breaking)) return "major";
  if (changes.some((change) => change.type === "feat")) return "minor";
  if (changes.some((change) => change.type === "fix" || change.type === "perf")) return "patch";
  return null;
}

export function nextVersion(version: string, bump: Bump): string {
  const [major, minor, patch] = version.split(".").map(Number);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function releaseNotes(changes: Change[], repoUrl: string): string {
  const line = (change: Change) => {
    const scope = change.scope ? `**${change.scope}:** ` : "";
    const description = change.description.replace(
      /\(#(\d+)\)$/,
      `([#$1](${repoUrl}/pull/$1))`,
    );
    return `- ${scope}${description} ([${change.sha.slice(0, 7)}](${repoUrl}/commit/${change.sha}))`;
  };
  const sections: [string, Change[]][] = [
    ["⚠ Breaking changes", changes.filter((change) => change.breaking)],
    ...SECTIONS.map(([type, title]): [string, Change[]] => [
      title,
      changes.filter((change) => !change.breaking && change.type === type),
    ]),
  ];
  return sections
    .filter(([, items]) => items.length > 0)
    .map(([title, items]) => `### ${title}\n\n${items.map(line).join("\n")}`)
    .join("\n\n");
}

const CHANGELOG_HEADER = `# Changelog

Every release of Boxjelly, generated from the [Conventional Commits](https://www.conventionalcommits.org) merged into \`main\`. Releases up to v2.1.2 are listed on [GitHub Releases](https://github.com/saifuddm/boxjelly/releases).
`;

/** The changelog with the new release added above the previous ones. */
export function addToChangelog(changelog: string, entry: string): string {
  const current = changelog.trim() ? changelog : CHANGELOG_HEADER;
  const at = current.indexOf("\n## ");
  if (at === -1) return `${current.trimEnd()}\n\n${entry}\n`;
  return `${current.slice(0, at)}\n${entry}\n${current.slice(at)}`;
}

/** The body of the changelog's section for a version, without its heading. */
export function changelogSection(changelog: string, version: string): string {
  const start = changelog.indexOf(`## [${version}]`);
  if (start === -1) return "";
  const body = changelog.indexOf("\n", start);
  const end = changelog.indexOf("\n## ", body);
  return changelog.slice(body, end === -1 ? undefined : end).trim();
}

function output(name: string, value: string) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function git(...args: string[]) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const notesPath = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (!dryRun && !notesPath) throw new Error("Pass a path for the release notes, or --dry-run.");

  const packageVersion: string = JSON.parse(readFileSync("package.json", "utf8")).version;
  if (!dryRun && !git("tag", "--list", `v${packageVersion}`)) {
    const changelog = existsSync("CHANGELOG.md") ? readFileSync("CHANGELOG.md", "utf8") : "";
    writeFileSync(notesPath!, `${changelogSection(changelog, packageVersion)}\n`);
    console.log(`Publishing v${packageVersion}, merged from the release pull request.`);
    output("publish", packageVersion);
    return;
  }

  const repoUrl = `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${process.env.GITHUB_REPOSITORY ?? "saifuddm/boxjelly"}`;
  const lastTag = git("describe", "--tags", "--abbrev=0", "--match", "v*");
  const changes = git("log", `${lastTag}..HEAD`, "--format=%H%x1f%s%x1f%b%x1e")
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [sha, subject, body = ""] = record.split("\x1f");
      return parseCommit({ sha, subject, body });
    })
    .filter((change): change is Change => change !== null);

  const bump = releaseBump(changes);
  if (!bump) {
    console.log(`No release: nothing since ${lastTag} is a feat, fix, perf, or breaking change.`);
    return;
  }

  const version = nextVersion(lastTag.slice(1), bump);
  const notes = releaseNotes(changes, repoUrl);
  const date = new Date().toISOString().slice(0, 10);
  const entry = `## [${version}](${repoUrl}/compare/${lastTag}...v${version}) (${date})\n\n${notes}\n`;
  console.log(`${lastTag} → v${version} (${bump})\n\n${notes}`);
  if (dryRun) return;

  execFileSync("npm", ["version", version, "--no-git-tag-version"], { stdio: "inherit" });
  const changelog = existsSync("CHANGELOG.md") ? readFileSync("CHANGELOG.md", "utf8") : "";
  writeFileSync("CHANGELOG.md", addToChangelog(changelog, entry));
  writeFileSync(notesPath!, `${notes}\n`);
  output("next", version);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
