import { describe, expect, it } from "vitest";
import { inOrder, itemLabel, toggleTask } from "../src/lib/box-helpers";
import {
  continueList,
  toggleInline,
  toggleLines,
  type Edit,
} from "../src/lib/markdown-edit";
import { readScan } from "../src/lib/qr-scan";
import { sharedNote } from "../src/lib/share-inbox";

describe("readScan", () => {
  const origin = "https://box.example";

  it("opens box pages on this site only", () => {
    const id = "ti4C-DmZTANZ5k-tuTVZ6w";
    expect(readScan(`https://box.example/${id}`, origin)).toEqual({
      path: `/${id}`,
    });
    expect(readScan("https://box.example/demo", origin)).toEqual({
      path: "/demo",
    });
    expect(readScan(`https://evil.example/${id}`, origin)).toBeNull();
    expect(
      readScan(`https://box.example.evil.example/${id}`, origin),
    ).toBeNull();
    expect(readScan("javascript:alert(1)", origin)).toBeNull();
    // Other pages on the site aren't boxes.
    for (const page of ["/", "/about", "/open", "/ti4C-DmZTANZ5k", `/${id}/x`])
      expect(readScan(`https://box.example${page}`, origin)).toBeNull();
  });

  it("reads pairing codes with or without the dash", () => {
    expect(readScan(" k7m-9p2 ", origin)).toEqual({ code: "K7M9P2" });
    expect(readScan("K7M9P2", origin)).toEqual({ code: "K7M9P2" });
    expect(readScan("K7M-9P", origin)).toBeNull();
  });
});

describe("checklist toggles", () => {
  const note = [
    "# Trip",
    "- [ ] tickets",
    "  * [X] passport",
    "1. [ ] book hotel",
    "> - [x] quoted",
    "- not a task [ ]",
    "```",
    "- [ ] in code",
    "```",
  ].join("\n");

  it("flips only the task on the given line", () => {
    const lines = (body: string) => body.split("\n");
    expect(lines(toggleTask(note, 1))[1]).toBe("- [x] tickets");
    expect(lines(toggleTask(note, 2))[2]).toBe("  * [ ] passport");
    expect(lines(toggleTask(note, 3))[3]).toBe("1. [x] book hotel");
    expect(lines(toggleTask(note, 4))[4]).toBe("> - [ ] quoted");
    // Every other line stays as it was.
    expect(lines(toggleTask(note, 1)).filter((l, i) => l !== lines(note)[i]))
      .toHaveLength(1);
  });

  it("leaves lines without a task alone", () => {
    expect(toggleTask(note, 0)).toBe(note);
    expect(toggleTask(note, 5)).toBe(note);
    expect(toggleTask(note, 40)).toBe(note);
  });
});

describe("composer formatting", () => {
  // "|" marks the caret, or both ends of the selection.
  const at = (s: string): Edit => {
    const start = s.indexOf("|");
    const end = s.indexOf("|", start + 1);
    return end === -1
      ? { text: s.replace("|", ""), start, end: start }
      : { text: s.replace(/\|/g, ""), start, end: end - 1 };
  };
  const show = ({ text, start, end }: Edit) =>
    start === end
      ? `${text.slice(0, start)}|${text.slice(start)}`
      : `${text.slice(0, start)}|${text.slice(start, end)}|${text.slice(end)}`;

  it("wraps and unwraps inline styles", () => {
    expect(show(toggleInline(at("a |big| deal"), "bold"))).toBe(
      "a **|big|** deal",
    );
    expect(show(toggleInline(at("a **|big|** deal"), "bold"))).toBe(
      "a |big| deal",
    );
    expect(show(toggleInline(at("a |**big**| deal"), "bold"))).toBe(
      "a |big| deal",
    );
    expect(show(toggleInline(at("x |"), "strike"))).toBe("x ~~|~~");
    // Italic inside bold adds a star instead of eating bold's.
    expect(show(toggleInline(at("**|big|**"), "italic"))).toBe("***|big|***");
    expect(show(toggleInline(at("***|big|***"), "italic"))).toBe("**|big|**");
    expect(show(toggleInline(at("|a\nb|"), "code"))).toBe("```\n|a\nb|\n```");
  });

  it("turns lines into lists and back", () => {
    expect(show(toggleLines(at("|milk\n\neggs|"), "task"))).toBe(
      "|- [ ] milk\n\n- [ ] eggs|",
    );
    // A list switches style instead of stacking markers.
    expect(show(toggleLines(at("- mi|lk"), "task"))).toBe("- [ ] mi|lk");
    expect(show(toggleLines(at("|- [x] a\n- [ ] b|"), "number"))).toBe(
      "|1. a\n2. b|",
    );
    expect(show(toggleLines(at("- [ ] mi|lk"), "task"))).toBe("mi|lk");
    // The line after a selection that ends at its start is left alone.
    expect(show(toggleLines(at("|a\n|b"), "quote"))).toBe("|> a|\nb");
    expect(show(toggleLines(at("|"), "heading"))).toBe("## |");
  });

  it("continues a list on Enter and ends it on an empty item", () => {
    expect(show(continueList(at("- [x] milk|"))!)).toBe("- [x] milk\n- [ ] |");
    expect(show(continueList(at("  9. nine|\nnext"))!)).toBe(
      "  9. nine\n  10. |\nnext",
    );
    expect(show(continueList(at("- a\n- [ ] |"))!)).toBe("- a\n\n|");
    expect(continueList(at("plain|"))).toBeNull();
  });
});

describe("item helpers", () => {
  const text = (id: string, body: string) => ({
    id,
    kind: "text" as const,
    body,
    filename: null,
    mimeType: null,
    sizeBytes: body.length,
    hideContent: false,
    createdAt: 0,
    linkMeta: null,
  });

  it("names items by their first words, site, or file name", () => {
    expect(itemLabel(text("a", "\n## - [ ] Buy milk\nmore"))).toBe(
      "“Buy milk”",
    );
    expect(itemLabel(text("a", "2. [x] Call Sam"))).toBe("“Call Sam”");
    expect(itemLabel(text("a", "- [ ] Read **[the guide](#a)**"))).toBe(
      "“Read the guide”",
    );
    expect(itemLabel(text("a", "https://www.example.com/a?b"))).toBe(
      "example.com",
    );
    expect(itemLabel(text("a", "x".repeat(60)))).toBe(`“${"x".repeat(39)}…”`);
    expect(
      itemLabel({ ...text("a", ""), kind: "file", filename: "plan.pdf" }),
    ).toBe("plan.pdf");
  });

  it("orders items by ID and keeps unknown ones at the newest end", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => text(id, id));
    expect(inOrder([a, b, c, d], ["c", "a", "b"]).map((i) => i.id)).toEqual([
      "c",
      "a",
      "b",
      "d",
    ]);
    // IDs for items that are gone are skipped.
    expect(inOrder([a, b], ["x", "b", "a"]).map((i) => i.id)).toEqual([
      "b",
      "a",
    ]);
  });
});

describe("sharedNote", () => {
  it("keeps a bare link a link, so the box shows a link card", () => {
    const url = "https://example.com/recipe";
    expect(sharedNote({ url })).toBe(url);
    expect(sharedNote({ title: "Pasta", text: "Pasta", url })).toBe(url);
    expect(sharedNote({ text: `Try this ${url}`, url })).toBe(`Try this ${url}`);
  });

  it("puts other text above the link, and is null when only files came", () => {
    expect(sharedNote({ text: "For Friday", url: "https://a.example" })).toBe(
      "For Friday\nhttps://a.example",
    );
    expect(sharedNote({ title: "Photo", text: "  " })).toBeNull();
  });
});
