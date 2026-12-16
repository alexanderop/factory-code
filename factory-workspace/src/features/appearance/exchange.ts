import { Schema as S } from "effect";
import { parse, type ParseError } from "jsonc-parser";
import { Design, Theme, Shade, extras, ansi, type ColorKey } from "./state.ts";
import { luminance, mix } from "./palette.ts";

const colors = S.Record(S.String, S.String);

const token = S.Struct({
  scope: S.optionalKey(S.Union([S.String, S.Array(S.String)])),
  settings: S.Struct({ foreground: S.optionalKey(S.String) }),
});

const file = S.Struct({
  ...Design.fields,
  name: S.optionalKey(S.String),
  appearance: S.optionalKey(Shade),
  type: S.optionalKey(S.String),
  canvas: S.optionalKey(S.String),
  accent: S.optionalKey(S.String),
  colors: S.optionalKey(colors),
  variants: S.optionalKey(
    S.Struct({ light: S.optionalKey(colors), dark: S.optionalKey(colors) }),
  ),
  tokenColors: S.optionalKey(S.Array(token)),
  semanticTokenColors: S.optionalKey(
    S.Record(S.String, S.Union([S.String, token.fields.settings])),
  ),
  include: S.optionalKey(S.String),
});

export function json<A>(source: string, decode: (value: S.Json) => A): A {
  if (source.length > 1_000_000) throw Error("Choose a theme file under 1 MB.");
  const errors: ParseError[] = [];

  const data: unknown = parse(source.replace(/^\uFEFF/, ""), errors, {
    allowTrailingComma: true,
  });

  if (errors.length)
    throw Error("Invalid JSON near character " + (errors[0].offset + 1) + ".");

  return decode(S.decodeUnknownSync(S.Json)(data));
}

export const decodeFile = S.decodeUnknownSync(file);

function color(value: string | undefined, base?: string) {
  if (!value || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value))
    return;

  const hex = (
    value.length < 6 ? "#" + value.slice(1).replace(/./g, "$&$&") : value
  ).toLowerCase();

  if (hex.length === 7 || hex.endsWith("ff")) return hex.slice(0, 7);

  if (base) return mix(base, hex.slice(0, 7), parseInt(hex.slice(7), 16) / 255);

  return;
}

const aliases: Partial<Record<ColorKey, string[]>> = {
  foreground: ["text", "editor.foreground"],
  sidebar: ["chrome", "sideBar.background", "activityBar.background"],
  surface: [
    "editorWidget.background",
    "panel.background",
    "dropdown.background",
  ],
  terminalBackground: ["terminal.background"],
  terminalForeground: ["terminal.foreground"],
  terminalCursor: ["terminalCursor.foreground"],
  terminalSelection: ["terminal.selectionBackground"],
  error: ["errorForeground", "editorError.foreground"],
  warning: ["editorWarning.foreground"],
  success: ["gitDecoration.addedResourceForeground"],
  selection: ["editor.selectionBackground", "selection.background"],
  border: ["panel.border", "sideBar.border"],
  input: ["input.background"],
  focus: ["focusBorder"],
  link: ["textLink.foreground"],
  hover: ["list.hoverBackground"],
  composer: ["chat.requestBackground", "input.background"],
  message: ["chat.requestBackground"],
  running: ["progressBar.background"],
  diffAdded: [
    "diffEditor.insertedLineBackground",
    "diffEditor.insertedTextBackground",
  ],
  diffRemoved: [
    "diffEditor.removedLineBackground",
    "diffEditor.removedTextBackground",
  ],
};

for (const name of ansi)
  aliases[name] = ["terminal.ansi" + name[0].toUpperCase() + name.slice(1)];

const scopes = new Map<string, ColorKey>(
  Object.entries({
    comment: "syntaxComment",
    string: "syntaxString",
    "string.regexp": "syntaxRegexp",
    regexp: "syntaxRegexp",
    keyword: "syntaxKeyword",
    storage: "syntaxKeyword",
    "keyword.operator": "syntaxOperator",
    operator: "syntaxOperator",
    variable: "syntaxVariable",
    parameter: "syntaxVariable",
    number: "syntaxNumber",
    "constant.numeric": "syntaxNumber",
    constant: "syntaxConstant",
    enumMember: "syntaxConstant",
    property: "syntaxProperty",
    "variable.other.property": "syntaxProperty",
    "support.type.property-name": "syntaxProperty",
    "entity.name.tag": "syntaxTag",
    invalid: "syntaxInvalid",
    "entity.name.function": "syntaxFunction",
    "support.function": "syntaxFunction",
    function: "syntaxFunction",
    method: "syntaxFunction",
    "entity.name.type": "syntaxType",
    "support.type": "syntaxType",
    "storage.type": "syntaxType",
    type: "syntaxType",
    class: "syntaxType",
    interface: "syntaxType",
  } satisfies Record<string, ColorKey>),
);

export function convert(raw: typeof file.Type): Theme {
  const values = {
    ...raw.colors,
    ...raw.variants?.[
      raw.appearance ?? (raw.type === "light" ? "light" : "dark")
    ],
  };

  const hc = new Map([
    ["hc-light", "#ffffff"],
    ["hc-black", "#000000"],
  ]);

  const canvas = color(
    raw.canvas ??
      values.canvas ??
      values["editor.background"] ??
      values["editorPane.background"] ??
      hc.get(raw.type ?? ""),
  );

  if (!canvas)
    throw Error(
      "Use a solid hex canvas or a VS Code theme with an editor background. For inherited themes choose the VSIX.",
    );

  const appearance =
    raw.appearance ??
    (raw.type === "light" || raw.type === "hc-light"
      ? "light"
      : raw.type === "dark" || raw.type === "hc-black"
        ? "dark"
        : luminance(canvas) > 0.179
          ? "light"
          : "dark");

  const accent = color(
    raw.accent ??
      values.accent ??
      values["button.background"] ??
      values.focusBorder ??
      values["activityBarBadge.background"] ??
      "#4477cc",
    canvas,
  );

  if (!accent) throw Error("Choose a valid hex accent.");
  const overrides: Partial<Record<ColorKey, string>> = {};

  for (const key of extras) {
    const base =
      key.startsWith("terminal") || ansi.some((x) => x === key)
        ? (overrides.terminalBackground ?? canvas)
        : canvas;

    for (const name of [key, ...(aliases[key] ?? [])]) {
      const hex = color(values[name], base);

      if (hex) {
        overrides[key] = hex;
        break;
      }
    }
  }

  function syntax(scope: string, value?: string) {
    const hex = color(value, canvas);

    if (!hex) return;
    const full = scope.trim().split(/\s+/).at(-1) ?? "";

    if (full === "variable" || full === "entity.name.tag")
      overrides.syntaxKey = hex;
    let key = full;

    while (key) {
      const mapped = scopes.get(key);

      if (mapped) {
        if (full === key || !overrides[mapped]) overrides[mapped] = hex;

        return;
      }

      key = key.slice(0, Math.max(0, key.lastIndexOf(".")));
    }
  }

  for (const t of raw.tokenColors ?? [])
    for (const scope of [t.scope ?? ""].flat().join(",").split(","))
      syntax(scope, t.settings.foreground);

  for (const [name, value] of Object.entries(raw.semanticTokenColors ?? {}))
    syntax(name, S.is(S.String)(value) ? value : value.foreground);

  return Theme.make({
    name: (raw.name?.trim() || "Imported theme").slice(0, 48),
    id: "",
    appearance,
    canvas,
    accent,
    colors: overrides,
    ...S.decodeUnknownSync(Design)(raw),
  });
}

export function readTheme(source: string): Theme | string {
  try {
    const raw = json(source, decodeFile);

    if (raw.include)
      return "This theme inherits another file. Choose its VSIX or use the installed theme picker.";

    return convert(raw);
  } catch (e) {
    return (
      "Could not read the theme. " +
      (e instanceof Error && e.message.length < 180
        ? e.message
        : "Choose a valid palette or VS Code theme.")
    );
  }
}

export function exportTheme({ id: _id, ...theme }: Theme) {
  return JSON.stringify({ version: 1, ...theme }, null, 2);
}
