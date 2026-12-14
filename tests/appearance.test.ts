import { describe, it, expect } from "vitest";
import { Schema as S } from "effect";
import {
  Appearance,
  builtins,
  cycle,
  defaults,
  duplicate,
  forget,
  resolveMode,
  saveTheme,
  theme,
} from "../src/features/appearance/state.ts";
import {
  contrast,
  palette,
  suitable,
} from "../src/features/appearance/palette.ts";
import { exportTheme, readTheme } from "../src/features/appearance/exchange.ts";

describe("appearance", () => {
  it("tracks independent light and dark choices through system changes and the cycle command", () => {
    const a = { ...defaults, light: "fern", dark: "harbor" };
    expect(resolveMode(a, false)).toBe("dark");
    expect(resolveMode(cycle(a), false)).toBe("light");
    expect(resolveMode(cycle(a), true)).toBe("dark");
    expect(resolveMode(cycle(cycle(a)), true)).toBe("light");
    expect(cycle(cycle(cycle(a)))).toEqual(a);
    expect(theme(a, "light").name).toBe("Fern");
    expect(theme({ ...a, light: "missing" }, "light").id).toBe("graphite");
  });
  it("keeps all built-in text, status colors and action labels legible against their surfaces", () => {
    for (const b of builtins) {
      for (const t of [b.dark, b.light]) {
        expect(suitable(t)).toBe(true);
        const p = palette(t);

        for (const bg of [p.bg, p.card, p.side, p.line])
          for (const color of [
            p.text,
            p.dim,
            p.quiet,
            p.subtle,
            p.blue,
            p.orange,
            p.red,
            p.green,
            p.purple,
            p.teal,
          ])
            expect(contrast(bg, color)).toBeGreaterThanOrEqual(4.5);

        for (const key of [
          "blue",
          "green",
          "red",
          "teal",
          "orange",
          "purple",
        ] as const)
          expect(contrast(p[key], p[`${key}-bg`])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.accent, p["on-accent"])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.terminal, p["terminal-fg"])).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });
  it("derives readable foreground colors and rejects inconsistent backgrounds and invalid storage", () => {
    const base = builtins[0].dark;

    const p = palette({
      ...base,
      accent: "#000000",
      colors: { foreground: base.canvas },
    });

    expect(contrast(p.bg, p.text)).toBeGreaterThanOrEqual(4.5);
    expect(suitable({ ...base, colors: { surface: "#fefefe" } })).toBe(false);
    expect(S.is(Appearance)({ ...defaults, motion: 500 })).toBe(false);
    expect(
      S.is(Appearance)({
        ...defaults,
        custom: [{ ...base, canvas: "url(file:)" }],
      }),
    ).toBe(false);
  });
  it("edits a copy, protects concurrent changes and removes only its own assignments", () => {
    const initial = { ...defaults, light: "orchid" };
    const copy = duplicate(builtins[1].dark);

    const a = S.decodeUnknownSync(Appearance)(
      saveTheme(initial, copy, "custom-a"),
    );

    const original = a.custom[0];
    const edit = { ...copy, original, theme: { ...original, name: "Sunrise" } };
    const b = S.decodeUnknownSync(Appearance)(saveTheme(a, edit, "unused"));
    expect(b.custom).toHaveLength(1);
    expect(theme(b, "dark").name).toEqual("Sunrise");
    expect(saveTheme(b, edit, "unused")).toMatch(/changed in another tab/);
    expect(forget(b, original.id)).toEqual(initial);
  });
  it("imports a T3 palette with mode overrides and discards CSS, paths and managed ids", () => {
    const t = readTheme(
      JSON.stringify({
        version: 1,
        name: "Sky",
        id: "graphite",
        appearance: "light",
        colors: { canvas: "#eee", accent: "#2882dd", text: "#111" },
        variants: { light: { canvas: "#fff" } },
        css: "@import url(https://example.org)",
        source: "ignored",
      }),
    );

    expect(t).toEqual({
      id: "",
      name: "Sky",
      appearance: "light",
      canvas: "#ffffff",
      accent: "#2882dd",
      colors: { foreground: "#111111" },
    });
    expect(
      readTheme(JSON.stringify({ canvas: "bad", accent: "#123" })),
    ).toMatch(/hex/);
    expect(readTheme("x".repeat(1_000_001))).toMatch(/1 MB/);
  });
  it("imports VS Code editor, terminal and syntax colors and round trips a portable palette", () => {
    const input = {
      name: "Night",
      type: "dark",
      colors: {
        "editor.background": "#111213",
        "sideBar.background": "#000",
        "terminal.foreground": "#aabbccff",
        "button.background": "#3366bb",
      },
      tokenColors: [
        { scope: ["variable", "string"], settings: { foreground: "#ccff88" } },
        { scope: "keyword, other", settings: { foreground: "#ff1199" } },
      ],
    };

    const result = readTheme(JSON.stringify(input));
    expect(result).toMatchObject({
      name: "Night",
      canvas: "#111213",
      accent: "#3366bb",
      colors: {
        sidebar: "#000000",
        terminalForeground: "#aabbcc",
        syntaxKey: "#ccff88",
        syntaxString: "#ccff88",
        syntaxKeyword: "#ff1199",
      },
    });
    const t = builtins[0].light;
    expect(readTheme(exportTheme(t))).toEqual({ ...t, id: "" });
  });
});
