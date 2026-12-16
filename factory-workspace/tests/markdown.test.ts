import { describe, it, expect } from "vitest";
import { destination, isMarkdown } from "../src/features/markdown/links.ts";
import { parse, tableText, type Part } from "../src/features/markdown/parse.ts";

function tokens(parts: Part[]): Part["token"][] {
  return parts.flatMap((part) => [part.token, ...tokens(part.children)]);
}

describe("Markdown previews", () => {
  it("keeps formulas out of code, prices, escaped text and other devices' preferences", () => {
    const sample = [
      "From $5 to $10, \\$cash\\$, `$literal$` and $x^2$ or \\(x_1\\).",
      "",
      "$$\nx=3\n$$",
      "",
      "\\[\\alpha+1\\]",
      "",
      "~~~ts\nconst price = '$1$'\n~~~",
      "",
      "$unclosed",
    ].join("\n");

    const formulas = (enabled: boolean) =>
      tokens(parse(sample, enabled) ?? [])
        .filter((t) => t.type.endsWith("_math"))
        .map((t) => [t.type, t.content]);

    expect(formulas(false)).toEqual([]);
    expect(formulas(true)).toEqual([
      ["inline_math", "x^2"],
      ["inline_math", "x_1"],
      ["display_math", "x=3"],
      ["display_math", "\\alpha+1"],
    ]);
    expect(formulas(false)).toEqual([]);
  });
  it("keeps HTML literal, rejects executable links and falls back for large documents", () => {
    const raw = "<img onerror=alert(1)> [click](javascript:alert(1))";
    const parsed = tokens(parse(raw, true) ?? []);
    expect(
      parsed.some((t) => t.type.startsWith("html") || t.type === "link_open"),
    ).toBe(false);
    expect(
      parsed.some((t) => t.type === "text" && t.content.includes("<img")),
    ).toBe(true);
    expect(parse("x".repeat(262145), false)).toBeNull();
    expect(parse("- *x*\n".repeat(3001), false)).toBeNull();
  });
  it("exports formatted text, escapes quotes and guards spreadsheet formulas", () => {
    const table = parse(
      '| Item | Value |\n|--|--|\n| **He** said "hi", yes | -3.2 |\n| =2+2 | $x^2$ |',
      true,
    )?.[0];

    if (!table) throw Error("Expected table");
    expect(tableText(table, ",")).toBe(
      'Item,Value\r\n"He said ""hi"", yes",-3.2\r\n\'=2+2,$x^2$',
    );
    expect(tableText(table, "\t")).toBe(
      'Item\tValue\nHe said "hi", yes\t-3.2\n\'=2+2\t$x^2$',
    );
  });
  it("resolves links inside the source checkout or leaves them inert", () => {
    expect(isMarkdown("Guide.MD")).toBe(true);
    expect(isMarkdown("Guide.md.txt")).toBe(false);
    expect(destination("https://example.org/a")).toEqual({
      url: "https://example.org/a",
    });
    expect(destination("/repo/dir/file.ts#L11", "/repo")).toEqual({
      path: "dir/file.ts",
    });
    expect(destination("../a%20b.md", "/repo", "docs/file.md")).toEqual({
      path: "a b.md",
    });
    expect(destination("./README.md")).toBeUndefined();

    for (const bad of [
      "//example.org",
      "https://secret@example.org",
      "file:///tmp/x",
      "javascript:alert(1)",
      "data:text/html,test",
      "/repo-other/app.ts",
      "/repo/../secret",
      "%2e%2e%2fx",
      "..%5cx",
      "%00bad",
      ".git/config",
      "%E8%88",
    ])
      expect(destination(bad, "/repo")).toBeUndefined();
  });
});
