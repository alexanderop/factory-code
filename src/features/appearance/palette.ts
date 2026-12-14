import type { Palette, Appearance, ColorKey } from "./state.ts";

function rgb(hex: string) {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
}

export function mix(from: string, to: string, w: number) {
  const b = rgb(to);

  return (
    "#" +
    rgb(from)
      .map((v, i) =>
        Math.round(v + (b[i] - v) * w)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export function luminance(hex: string) {
  const linear = rgb(hex).map((v) =>
    v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
  );

  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);

  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const white = "#ffffff",
  black = "#000000";

const ink = (bg: string) =>
  contrast(bg, white) > contrast(bg, black) ? white : black;

function readable(color: string, bg: string, min: number) {
  const best = ink(bg);

  for (let i = 0; i < 20; i++) {
    const value = mix(color, best, i / 20);

    if (contrast(value, bg) >= min) return value;
  }

  return best;
}

export function suitable(t: Palette) {
  const dark = t.appearance === "dark";

  return [
    t.canvas,
    t.colors.sidebar,
    t.colors.surface,
    t.colors.terminalBackground,
    t.colors.input,
    t.colors.composer,
    t.colors.message,
    t.colors.hover,
  ].every((c) => !c || (dark ? luminance(c) < 0.12 : luminance(c) > 0.42));
}

export function palette(t: Palette) {
  const dark = t.appearance === "dark",
    c = t.colors,
    bg = t.canvas,
    ref = dark ? white : black;

  const shade = (n: number) => mix(bg, ref, n);
  // Derived surfaces must stay on the same side of the contrast crossover.
  // Otherwise the foreground chosen for a hover can be unreadable on the canvas.
  const surface = (amount: number) => readable(shade(amount), ref, 4.65);
  const card = c.surface ?? surface(dark ? 0.063 : 0.026);
  const side = c.sidebar ?? surface(dark ? 0.02 : 0.045);

  const hover = c.hover ?? surface(dark ? 0.16 : 0.115);

  const line = surface(dark ? 0.125 : 0.096);
  const raised = surface(dark ? 0.1 : 0.058);

  const panel = [
    bg,
    card,
    side,
    c.input ?? bg,
    c.message ?? bg,
    c.composer ?? bg,
    hover,
    line,
    raised,
  ].sort((a, b) => contrast(a, ref) - contrast(b, ref))[0];

  const fg = (color: string) => readable(color, panel, 4.6);
  const text = fg(c.foreground ?? shade(0.94));
  const blue = fg(t.accent);
  const green = fg(c.success ?? (dark ? "#42c797" : "#097246"));
  const red = fg(c.error ?? (dark ? "#ed7874" : "#b52f3f"));
  const orange = fg(c.warning ?? (dark ? "#f3bb35" : "#924400"));
  const purple = fg(dark ? "#b69eff" : "#7042a6");
  const teal = fg(dark ? "#74d7cd" : "#06696c");

  const tint = (color: string, requested?: string) => {
    const start = requested ?? mix(bg, color, dark ? 0.19 : 0.105);

    return readable(start, color, 4.5);
  };

  const term = c.terminalBackground ?? shade(dark ? 0.035 : 0.018);
  const termText = readable(c.terminalForeground ?? text, term, 6);
  const accent = readable(t.accent, bg, 3.2);
  const onAccent = ink(accent);

  return {
    bg,
    side,
    card,
    text,
    blue,
    green,
    red,
    orange,
    purple,
    teal,
    accent,
    "on-accent": onAccent,
    "accent-hover": mix(accent, onAccent === white ? black : white, 0.12),
    "blue-bg": tint(blue),
    "red-bg": tint(red),
    "green-bg": tint(green),
    "orange-bg": tint(orange),
    "purple-bg": tint(purple),
    "teal-bg": tint(teal),
    "blue-edge": mix(bg, blue, 0.52),
    "red-edge": mix(bg, red, 0.52),
    "green-edge": mix(bg, green, 0.52),
    "orange-edge": mix(bg, orange, 0.52),
    "purple-edge": mix(bg, purple, 0.52),
    quiet: fg(shade(0.57)),
    dim: fg(shade(0.67)),
    subtle: fg(shade(0.78)),
    line,
    edge: c.border ?? shade(dark ? 0.19 : 0.18),
    outline: shade(0.32),
    raised,
    hover,
    field: c.input ?? surface(dark ? 0.078 : 0.01),
    muted: shade(0.37),
    focus: fg(c.focus ?? blue),
    link: fg(c.link ?? blue),
    composer: c.composer ?? card,
    message: c.message ?? line,
    running: fg(c.running ?? blue),
    "diff-added": tint(green, c.diffAdded),
    "diff-removed": tint(red, c.diffRemoved),
    selection: tint(text, c.selection ?? mix(bg, blue, dark ? 0.31 : 0.21)),
    "terminal-cursor": readable(c.terminalCursor ?? green, term, 3),
    "terminal-selection": tint(
      termText,
      c.terminalSelection ?? mix(term, blue, dark ? 0.31 : 0.21),
    ),
    "syntax-comment": fg(c.syntaxComment ?? shade(0.57)),
    "syntax-number": fg(c.syntaxNumber ?? orange),
    "syntax-type": fg(c.syntaxType ?? teal),
    "syntax-function": fg(c.syntaxFunction ?? c.syntaxKey ?? purple),
    "syntax-variable": fg(c.syntaxVariable ?? text),
    "syntax-operator": fg(c.syntaxOperator ?? text),
    "syntax-constant": fg(c.syntaxConstant ?? orange),
    "syntax-property": fg(c.syntaxProperty ?? c.syntaxKey ?? purple),
    "syntax-tag": fg(c.syntaxTag ?? c.syntaxKeyword ?? red),
    "syntax-regexp": fg(c.syntaxRegexp ?? c.syntaxString ?? orange),
    "syntax-invalid": fg(c.syntaxInvalid ?? red),

    terminal: term,
    "terminal-fg": termText,
    "syntax-key": fg(c.syntaxKey ?? purple),
    "syntax-string": fg(c.syntaxString ?? (dark ? "#ffc58b" : "#995611")),
    "syntax-keyword": fg(c.syntaxKeyword ?? (dark ? "#ff9fb2" : "#a41a5c")),
  };
}

export type Swatches = ReturnType<typeof palette>;

export function typography(a: Appearance) {
  const base = '"SFMono-Regular", Consolas, "Liberation Mono", monospace';
  const mono = a.mono === "System mono" ? base : '"' + a.mono + '", ' + base;

  return {
    mono,
    "chat-font": {
      System: "system-ui, sans-serif",
      Humanist: '"Trebuchet MS", "Gill Sans", sans-serif',
      Serif: "Georgia, serif",
      Mono: mono,
    }[a.font],
    "chat-size": a.chat + "px",
    "code-size": a.code + "px",
    motion: a.motion + "ms",
  };
}

export const fields: Record<ColorKey, keyof Swatches> = {
  foreground: "text",
  sidebar: "side",
  surface: "card",
  terminalBackground: "terminal",
  terminalForeground: "terminal-fg",
  terminalCursor: "terminal-cursor",
  terminalSelection: "terminal-selection",
  success: "green",
  error: "red",
  warning: "orange",
  syntaxKey: "syntax-key",
  syntaxString: "syntax-string",
  syntaxKeyword: "syntax-keyword",
  syntaxComment: "syntax-comment",
  syntaxType: "syntax-type",
  syntaxNumber: "syntax-number",
  syntaxFunction: "syntax-function",
  syntaxVariable: "syntax-variable",
  syntaxOperator: "syntax-operator",
  syntaxConstant: "syntax-constant",
  syntaxProperty: "syntax-property",
  syntaxTag: "syntax-tag",
  syntaxRegexp: "syntax-regexp",
  syntaxInvalid: "syntax-invalid",
  hover: "hover",
  selection: "selection",
  input: "field",
  focus: "focus",
  border: "edge",
  link: "link",
  running: "running",
  diffAdded: "diff-added",
  diffRemoved: "diff-removed",
  composer: "composer",
  message: "message",
  black: "quiet",
  white: "terminal-fg",
  red: "red",
  green: "green",
  blue: "blue",
  yellow: "orange",
  magenta: "purple",
  cyan: "teal",
  brightBlack: "dim",
  brightWhite: "terminal-fg",
  brightRed: "red",
  brightGreen: "green",
  brightBlue: "blue",
  brightYellow: "orange",
  brightMagenta: "purple",
  brightCyan: "teal",
};
