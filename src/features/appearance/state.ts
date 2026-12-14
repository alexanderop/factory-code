import { Schema as S, Struct } from "effect";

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

export const ansi = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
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
  syntaxComment: S.optionalKey(Hex),
  syntaxNumber: S.optionalKey(Hex),
  syntaxType: S.optionalKey(Hex),
  syntaxFunction: S.optionalKey(Hex),
  syntaxVariable: S.optionalKey(Hex),
  syntaxOperator: S.optionalKey(Hex),
  syntaxConstant: S.optionalKey(Hex),
  syntaxProperty: S.optionalKey(Hex),
  syntaxTag: S.optionalKey(Hex),
  syntaxRegexp: S.optionalKey(Hex),
  syntaxInvalid: S.optionalKey(Hex),
  selection: S.optionalKey(Hex),
  border: S.optionalKey(Hex),
  input: S.optionalKey(Hex),
  focus: S.optionalKey(Hex),
  link: S.optionalKey(Hex),
  hover: S.optionalKey(Hex),
  composer: S.optionalKey(Hex),
  message: S.optionalKey(Hex),
  running: S.optionalKey(Hex),
  diffAdded: S.optionalKey(Hex),
  diffRemoved: S.optionalKey(Hex),
  terminalCursor: S.optionalKey(Hex),
  terminalSelection: S.optionalKey(Hex),
  black: S.optionalKey(Hex),
  red: S.optionalKey(Hex),
  green: S.optionalKey(Hex),
  yellow: S.optionalKey(Hex),
  blue: S.optionalKey(Hex),
  magenta: S.optionalKey(Hex),
  cyan: S.optionalKey(Hex),
  white: S.optionalKey(Hex),
  brightBlack: S.optionalKey(Hex),
  brightRed: S.optionalKey(Hex),
  brightGreen: S.optionalKey(Hex),
  brightYellow: S.optionalKey(Hex),
  brightBlue: S.optionalKey(Hex),
  brightMagenta: S.optionalKey(Hex),
  brightCyan: S.optionalKey(Hex),
  brightWhite: S.optionalKey(Hex),
});

export const extras = Struct.keys(Colors.fields);

export type ColorKey = keyof typeof Colors.fields;

export const densities = ["Compact", "Comfortable", "Spacious"] as const;

export const Design = S.Struct({
  density: S.optionalKey(S.Literals(densities)),
  radius: S.optionalKey(S.Int.check(S.isBetween({ minimum: 0, maximum: 20 }))),
  leading: S.optionalKey(
    S.Int.check(S.isBetween({ minimum: 120, maximum: 200 })),
  ),
});

export type Design = typeof Design.Type;

export const Palette = S.Struct({
  name: S.String.check(S.isMaxLength(48)),
  appearance: Shade,
  canvas: Hex,
  accent: Hex,
  colors: Colors,
  ...Design.fields,
});

export type Palette = typeof Palette.Type;

export const Theme = S.Struct({ id: S.String, ...Palette.fields });

export type Theme = typeof Theme.Type;

const size = S.Int.check(S.isBetween({ minimum: 11, maximum: 24 }));

export const Background = S.String.check(
  S.isMaxLength(400000),
  S.isPattern(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
);

export const Appearance = S.Struct({
  projects: S.optionalKey(
    S.Record(S.String, S.Struct({ id: S.String, shade: Shade })),
  ),
  background: S.optionalKey(Background),
  opacity: S.optionalKey(S.Int.check(S.isBetween({ minimum: 0, maximum: 50 }))),
  css: S.optionalKey(S.String.check(S.isMaxLength(10000))),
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
  chat: 15,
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

export function activeTheme(
  a: Appearance,
  systemDark: boolean,
  project: string,
) {
  const local = a.projects?.[project];

  if (local) {
    const found =
      builtins.find((b) => b.id === local.id)?.[local.shade] ??
      a.custom.find((c) => c.id === local.id && c.appearance === local.shade);

    if (found) return found;
  }

  return theme(a, resolveMode(a, systemDark));
}

export function unchanged(a: Appearance, original: Theme) {
  const saved = a.custom.find((t) => t.id === original.id);

  return (
    !!saved &&
    saved.name === original.name &&
    saved.appearance === original.appearance &&
    saved.canvas === original.canvas &&
    saved.accent === original.accent &&
    saved.density === original.density &&
    saved.radius === original.radius &&
    saved.leading === original.leading &&
    extras.every((key) => saved.colors[key] === original.colors[key])
  );
}

export function forget(a: Appearance, id: string) {
  return {
    ...a,
    ...(a.projects && {
      projects: Object.fromEntries(
        Object.entries(a.projects).filter(([, v]) => v.id !== id),
      ),
    }),
    custom: a.custom.filter((c) => c.id !== id),
    dark: a.dark === id ? defaults.dark : a.dark,
    light: a.light === id ? defaults.light : a.light,
  };
}

export const Editor = S.Struct({
  importing: S.optionalKey(S.Boolean),
  installed: S.optionalKey(S.Boolean),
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
  project?: string,
): Appearance | string {
  const t = e.theme;

  if (!t.name.trim()) return "Enter a theme name.";

  if (e.original && !unchanged(a, e.original))
    return "This theme changed in another tab. Reopen it before saving.";

  if (!e.original && a.custom.length >= 60)
    return "Remove a custom theme before adding another.";
  const saved = { ...t, id: e.original ? t.id : id, name: t.name.trim() };

  const previous =
    e.original && e.original.appearance !== t.appearance ? forget(a, t.id) : a;

  const custom = [...previous.custom.filter((c) => c.id !== saved.id), saved];

  if (project && a.projects?.[project])
    return {
      ...previous,
      custom,
      projects: {
        ...previous.projects,
        [project]: { id: saved.id, shade: saved.appearance },
      },
    };

  return { ...previous, custom, mode: t.appearance, [t.appearance]: saved.id };
}
