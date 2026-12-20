import { describe, expect, it } from "vitest";
import {
  addToChangelog,
  changelogSection,
  nextVersion,
  parseCommit,
  releaseBump,
  releaseNotes,
  type Change,
} from "../scripts/release.ts";

const change = (subject: string, body = "") =>
  parseCommit({ sha: "abcdef1234567890", subject, body });

const changes = (...subjects: string[]) =>
  subjects.map((subject) => change(subject)).filter((c): c is Change => c !== null);

describe("release bump", () => {
  it("releases nothing for commits that are not feat, fix, perf, or breaking", () => {
    expect(
      releaseBump(changes("docs: explain codes", "chore(release): v2.2.0", "Merge pull request #3 from x/y", "Add a thing")),
    ).toBeNull();
  });

  it("takes the largest bump among the commits", () => {
    expect(releaseBump(changes("fix: a", "perf: b"))).toBe("patch");
    expect(releaseBump(changes("fix: a", "feat(box): b"))).toBe("minor");
    expect(releaseBump(changes("feat: a", "refactor(api)!: b"))).toBe("major");
  });

  it("treats a BREAKING CHANGE footer as major", () => {
    const breaking = change("fix: drop v1 codes", "Some detail.\n\nBREAKING CHANGE: old codes stop working");
    expect(releaseBump([breaking!])).toBe("major");
  });

  it("resets lower parts of the version", () => {
    expect(nextVersion("2.1.2", "patch")).toBe("2.1.3");
    expect(nextVersion("2.1.2", "minor")).toBe("2.2.0");
    expect(nextVersion("2.1.2", "major")).toBe("3.0.0");
  });
});

describe("release notes", () => {
  it("groups changes, links pull requests and commits, and leaves out other types", () => {
    const notes = releaseNotes(
      changes("feat(box): add pull to refresh (#33)", "fix: keep notes on refresh", "feat!: drop old codes", "chore: tidy"),
      "https://github.com/o/r",
    );
    expect(notes).toBe(
      [
        "### ⚠ Breaking changes",
        "",
        "- drop old codes ([abcdef1](https://github.com/o/r/commit/abcdef1234567890))",
        "",
        "### Features",
        "",
        "- **box:** add pull to refresh ([#33](https://github.com/o/r/pull/33)) ([abcdef1](https://github.com/o/r/commit/abcdef1234567890))",
        "",
        "### Fixes",
        "",
        "- keep notes on refresh ([abcdef1](https://github.com/o/r/commit/abcdef1234567890))",
      ].join("\n"),
    );
  });

  it("adds the newest release above older ones", () => {
    const first = addToChangelog("", "## 2.2.0\n\nfirst\n");
    const second = addToChangelog(first, "## 2.3.0\n\nsecond\n");
    expect(second.startsWith("# Changelog\n")).toBe(true);
    expect(second.indexOf("## 2.3.0")).toBeLessThan(second.indexOf("## 2.2.0"));
  });

  it("reads one version's section back as release notes", () => {
    const changelog = addToChangelog(
      addToChangelog("", "## [2.2.0](u) (d)\n\n### Fixes\n\n- old\n"),
      "## [2.2.1](u) (d)\n\n### Fixes\n\n- new\n",
    );
    expect(changelogSection(changelog, "2.2.1")).toBe("### Fixes\n\n- new");
    expect(changelogSection(changelog, "2.2.0")).toBe("### Fixes\n\n- old");
    expect(changelogSection(changelog, "2.2")).toBe("");
  });
});
