import { Schema as S } from "effect";

export const modes = ["system", "light", "dark"] as const;
export const faces = ["System", "Humanist", "Serif", "Mono"] as const;

export const families = [
  "System mono",
  "Menlo",
  "Consolas",
  "JetBrains Mono",
] as const;

export const Shade = S.Literals(["dark", "light"]);

export type Shade = typeof Shade.Type;

export const Hex = S.String.check(S.isPattern(/^#[0-9a-f]{6}$/i));

export const extras = [
  "foreground",
  "sidebar",
  "surface",
  "terminalBackground",
  "terminalForeground",
  "success",
  "error",
  "warning",
  "syntaxKey",
  "syntaxString",
  "syntaxKeyword",
] as const;

const Colors = S.Struct({
  foreground: S.optionalKey(Hex),
  sidebar: S.optionalKey(Hex),
  surface: S.optionalKey(Hex),
  terminalBackground: S.optionalKey(Hex),
  terminalForeground: S.optionalKey(Hex),
  success: S.optionalKey(Hex),
  error: S.optionalKey(Hex),
  warning: S.optionalKey(Hex),
  syntaxKey: S.optionalKey(Hex),
  syntaxString: S.optionalKey(Hex),
  syntaxKeyword: S.optionalKey(Hex),
});

export const Palette = S.Struct({
  name: S.String.check(S.isMaxLength(48)),
  appearance: Shade,
  canvas: Hex,
  accent: Hex,
  colors: Colors,
});

export type Palette = typeof Palette.Type;

export const Theme = S.Struct({ id: S.String, ...Palette.fields });

export type Theme = typeof Theme.Type;

const size = S.Int.check(S.isBetween({ minimum: 11, maximum: 24 }));

export const Appearance = S.Struct({
  math: S.optionalKey(S.Boolean),
  mode: S.Literals(modes),
  light: S.String,
  dark: S.String,
  custom: S.Array(Theme).check(S.isMaxLength(60)),
  font: S.Literals(faces),
  mono: S.Literals(families),
  chat: size,
  code: size,
  terminal: size,
  motion: S.Int.check(S.isBetween({ minimum: 0, maximum: 400 })),
});

export type Appearance = typeof Appearance.Type;

export const defaults: Appearance = {
  math: false,
  mode: "dark",
  light: "graphite",
  dark: "graphite",
  custom: [],
  font: "System",
  mono: "System mono",
  chat: 14,
  code: 13,
  terminal: 13,
  motion: 0,
};

export const builtins = [
  ["graphite", "Graphite", "#000000", "#3869e9", "#ffffff", "#2859d0"],
  ["harbor", "Harbor", "#0b1424", "#579aff", "#f1f7fe", "#1961aa"],
  ["fern", "Fern", "#0a1715", "#45c6a2", "#f2f8f2", "#0b7560"],
  ["sunset", "Sunset", "#1d1416", "#f59667", "#fff7eb", "#a94114"],
  ["orchid", "Orchid", "#181427", "#af8cfe", "#f9f6ff", "#6841ca"],
  ["slate", "Slate", "#181a1d", "#c0c6d0", "#f2f3f5", "#3b4a60"],
].map(([id, name, canvas, accent, paper, ink]) => ({
  id,
  name,
  dark: Theme.make({
    id,
    name,
    appearance: "dark",
    canvas,
    accent,
    colors: {},
  }),
  light: Theme.make({
    id,
    name,
    appearance: "light",
    canvas: paper,
    accent: ink,
    colors: {},
  }),
}));

export const resolveMode = (a: Appearance, systemDark: boolean): Shade =>
  a.mode === "system" ? (systemDark ? "dark" : "light") : a.mode;

export const cycle = (a: Appearance) => ({
  ...a,
  mode: modes[(modes.indexOf(a.mode) + 1) % modes.length],
});

export function theme(a: Appearance, shade: Shade) {
  const id = a[shade];

  return (
    builtins.find((b) => b.id === id)?.[shade] ??
    a.custom.find((c) => c.id === id && c.appearance === shade) ??
    builtins[0][shade]
  );
}

export function forget(a: Appearance, id: string) {
  return {
    ...a,
    custom: a.custom.filter((c) => c.id !== id),
    dark: a.dark === id ? defaults.dark : a.dark,
    light: a.light === id ? defaults.light : a.light,
  };
}

export const Editor = S.Struct({
  theme: Theme,
  source: S.String,
  original: S.NullOr(Theme),
});

export type Editor = typeof Editor.Type;

export function duplicate(t: Theme): Editor {
  return {
    theme: { ...t, id: "", name: (t.name + " copy").slice(0, 48) },
    source: "",
    original: null,
  };
}

export function saveTheme(
  a: Appearance,
  e: Editor,
  id: string,
): Appearance | string {
  const t = e.theme;

  if (!t.name.trim()) return "Enter a theme name.";

  if (
    e.original &&
    JSON.stringify(a.custom.find((c) => c.id === t.id)) !==
      JSON.stringify(e.original)
  )
    return "This theme changed in another tab. Reopen it before saving.";

  if (!e.original && a.custom.length >= 60)
    return "Remove a custom theme before adding another.";
  const saved = { ...t, id: e.original ? t.id : id, name: t.name.trim() };

  const previous =
    e.original && e.original.appearance !== t.appearance ? forget(a, t.id) : a;

  const custom = [...previous.custom.filter((c) => c.id !== saved.id), saved];

  return { ...previous, custom, mode: t.appearance, [t.appearance]: saved.id };
}
