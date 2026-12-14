import { describe, it, expect } from "vitest";
import {
  BlobWriter,
  TextReader,
  ZipWriter,
} from "@zip.js/zip.js/index-native.js";
import { readVsix, unpack } from "../src/features/appearance/pack.ts";
import { readTheme, exportTheme } from "../src/features/appearance/exchange.ts";
import { customRules } from "../src/features/appearance/custom.ts";
import {
  activeTheme,
  defaults,
  duplicate,
  saveTheme,
  forget,
  builtins,
  Appearance,
  Theme,
} from "../src/features/appearance/state.ts";
import {
  contrast,
  palette,
  suitable,
} from "../src/features/appearance/palette.ts";
import { Schema as S } from "effect";

const files = {
  "package.json": JSON.stringify({
    contributes: {
      themes: [
        { label: "Ocean", uiTheme: "vs-dark", path: "./themes/dark.json" },
        { label: "Snow", uiTheme: "vs", path: "./themes/light.json" },
      ],
    },
  }),
  "base.json": JSON.stringify({
    colors: {
      "editor.background": "#151515",
      "terminal.ansiBrightBlue": "#ffeedd",
      "button.background": "#ff000080",
    },
    tokenColors: [
      { scope: "comment.line", settings: { foreground: "#aaffdd" } },
    ],
  }),
  "themes/dark.json":
    '{ // inherited\n "include":"../base.json","semanticTokenColors":{"function":"#ff6060"},}',
  "themes/light.json": '{"colors":{"editor.background":"#fff"}}',
};

describe("Theme packs", () => {
  it("reads JSONC, inherited colors, alpha, ANSI and syntax without executing an extension", async () => {
    const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });

    for (const [key, value] of Object.entries(files))
      await writer.add("extension/" + key, new TextReader(value));
    await writer.add(
      "extension/main.js",
      new TextReader('throw Error("Never run")'),
    );
    const themes = await readVsix(await writer.close());
    expect(themes).toMatchObject([
      {
        name: "Ocean",
        appearance: "dark",
        canvas: "#151515",
        accent: "#8a0a0a",
        colors: {
          brightBlue: "#ffeedd",
          syntaxComment: "#aaffdd",
          syntaxFunction: "#ff6060",
        },
      },
      { name: "Snow", appearance: "light", canvas: "#ffffff" },
    ]);
    expect(readTheme(exportTheme(themes[0]))).toEqual(themes[0]);
  });
  it("rejects escaping paths and cycles while keeping independent variants", () => {
    const loop = '{"include":"dark.json"}';
    expect(
      unpack({ ...files, "themes/dark.json": loop }).map((t) => t.name),
    ).toEqual(["Snow"]);
    expect(() =>
      unpack({
        ...files,
        "themes/dark.json": loop,
        "themes/light.json": '{"include":"../../base.json"}',
      }),
    ).toThrow(/No usable/);
    expect(readTheme(loop)).toMatch(/inherits/);
    expect(readTheme('{"canvas":"#ffffff","accent":"#345",}')).toMatchObject({
      appearance: "light",
    });
  });
  it("allows local visual overrides and excludes them from portable themes", () => {
    expect(customRules(".sidebar { color: var(--text); }")).toContain(
      ".shell .sidebar",
    );

    for (const css of [
      ".sidebar {background-image:url(https://example.org)}",
      ".dialog {color:red}",
      ".report {display:none}",
      '@import "file";',
    ])
      expect(() => customRules(css)).toThrow();

    const t = S.decodeUnknownSync(Theme)(
      readTheme(
        '{"canvas":"#111","radius":0,"density":"Compact","leading":180,"css":".sidebar {color:red}"}',
      ),
    );

    expect(readTheme(exportTheme(t))).toEqual(t);
    expect(t).not.toHaveProperty("css");
    expect(readTheme('{"canvas":"#111","radius":-1}')).toMatch(
      /Could not read/,
    );
  });
  it("keeps local assignments independent from system choices and cleans up deleted palettes", () => {
    const a = Appearance.make({
      ...defaults,
      mode: "system",
      projects: { a: { id: "harbor", shade: "light" } },
    });

    const result = S.decodeUnknownSync(Appearance)(
      saveTheme(a, duplicate(builtins[2].dark), "custom-x", "a"),
    );

    expect(activeTheme(result, false, "a").id).toBe("custom-x");
    expect(activeTheme(result, false, "b")).toEqual(builtins[0].light);
    expect(forget(result, "custom-x").projects).toEqual({});
  });
  it("keeps custom status text readable even near the allowed luminance boundary", () => {
    for (const canvas of [
      "#606060",
      "#404040",
      "#515151",
      "#202020",
      "#181428",
    ]) {
      const t = { ...builtins[0].dark, canvas };
      expect(suitable(t)).toBe(true);
      const p = palette(t);

      for (const bg of [
        p.bg,
        p.card,
        p.side,
        p.hover,
        p.raised,
        p.message,
        p.composer,
        p.line,
      ])
        for (const color of [p.text, p.dim, p.red, p.green, p.blue, p.orange])
          expect(contrast(bg, color)).toBeGreaterThanOrEqual(4.5);

      for (const token of [
        "blue",
        "red",
        "green",
        "orange",
        "purple",
        "teal",
      ] as const)
        expect(contrast(p[token], p[`${token}-bg`])).toBeGreaterThanOrEqual(
          4.5,
        );
    }
  });
});
