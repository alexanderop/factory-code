import { Schema as S } from "effect";
import { Hex, Theme, Shade, extras } from "./state.ts";

const colors = S.Record(S.String, S.String);

const file = S.Struct({
  name: S.optionalKey(S.String),
  appearance: S.optionalKey(Shade),
  type: S.optionalKey(S.String),
  canvas: S.optionalKey(S.String),
  accent: S.optionalKey(S.String),
  colors: S.optionalKey(colors),
  variants: S.optionalKey(
    S.Struct({ light: S.optionalKey(colors), dark: S.optionalKey(colors) }),
  ),
  tokenColors: S.optionalKey(
    S.Array(
      S.Struct({
        scope: S.optionalKey(S.Union([S.String, S.Array(S.String)])),
        settings: S.Struct({ foreground: S.optionalKey(S.String) }),
      }),
    ),
  ),
});

const decode = S.decodeSync(S.fromJsonString(file));
const valid: (v: string) => boolean = S.is(Hex);

function color(value: string | undefined) {
  if (!value) return;

  if (valid(value)) return value.toLowerCase();

  if (/^#[a-f0-9]{3}$/i.test(value))
    return (
      "#" +
      value
        .slice(1)
        .split("")
        .map((n) => n + n)
        .join("")
        .toLowerCase()
    );

  if (/^#[a-f0-9]{6}ff$/i.test(value)) return value.slice(0, 7).toLowerCase();

  return;
}

const aliases = {
  foreground: ["text", "editor.foreground"],
  sidebar: ["chrome", "sideBar.background"],
  surface: ["editorWidget.background", "panel.background"],
  terminalBackground: ["terminal.background"],
  terminalForeground: ["terminal.foreground"],
  error: ["errorForeground", "editorError.foreground"],
  warning: ["editorWarning.foreground"],
  success: ["gitDecoration.addedResourceForeground"],
  syntaxKey: [],
  syntaxString: [],
  syntaxKeyword: [],
};

// Imported files describe data only. Do not retain extension paths, styles,
// embedded assets, scripts or ids from other applications.
export function readTheme(source: string): Theme | string {
  if (source.length > 1_000_000) return "Choose a theme file under 1 MB.";

  try {
    const raw = decode(source);

    const appearance =
      raw.appearance ??
      (raw.type === "light" || raw.type === "hc-light" ? "light" : "dark");

    const values = { ...raw.colors, ...raw.variants?.[appearance] };

    const canvas = color(
      raw.canvas ?? values.canvas ?? values["editor.background"],
    );

    const accent = color(
      raw.accent ??
        values.accent ??
        values["button.background"] ??
        values.focusBorder ??
        values["activityBarBadge.background"] ??
        "#4477cc",
    );

    if (!canvas || !accent)
      return "Use a solid hex canvas and accent, or a VS Code theme with an editor background.";
    const overrides: Partial<Record<(typeof extras)[number], string>> = {};

    for (const key of extras) {
      const hex = color(
        values[key] ?? aliases[key].map((k) => values[k]).find(Boolean),
      );

      if (hex) overrides[key] = hex;
    }

    for (const token of raw.tokenColors ?? []) {
      const groups = [token.scope ?? ""].flat().join(",").split(",");
      const hex = color(token.settings.foreground);

      if (!hex) continue;

      for (const group of groups) {
        const scope = group.trim();

        if (scope === "string") overrides.syntaxString = hex;

        if (scope === "keyword") overrides.syntaxKeyword = hex;

        if (scope === "variable" || scope === "entity.name.tag")
          overrides.syntaxKey = hex;
      }
    }

    return Theme.make({
      name: (raw.name?.trim() || "Imported theme").slice(0, 48),
      id: "",
      appearance,
      canvas,
      accent,
      colors: overrides,
    });
  } catch {
    return "Could not read the theme. Choose valid palette or VS Code JSON without comments.";
  }
}

export function exportTheme({
  name,
  appearance,
  canvas,
  accent,
  colors,
}: Theme) {
  return JSON.stringify(
    { version: 1, name, appearance, canvas, accent, colors },
    null,
    2,
  );
}
