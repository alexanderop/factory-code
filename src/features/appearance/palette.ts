import type { Palette, Appearance } from "./state.ts";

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

function luminance(hex: string) {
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
  ].every((c) => !c || (dark ? luminance(c) < 0.12 : luminance(c) > 0.42));
}

export function palette(t: Palette) {
  const dark = t.appearance === "dark",
    c = t.colors,
    bg = t.canvas,
    ref = dark ? white : black;

  const shade = (n: number) => mix(bg, ref, n);
  const card = c.surface ?? shade(dark ? 0.063 : 0.026);
  const side = c.sidebar ?? shade(dark ? 0.02 : 0.045);

  const panel = [bg, card, side, shade(dark ? 0.13 : 0.09)].sort(
    (a, b) => contrast(a, ref) - contrast(b, ref),
  )[0];

  const fg = (color: string) => readable(color, panel, 4.6);
  const text = fg(c.foreground ?? shade(0.94));
  const blue = fg(t.accent);
  const green = fg(c.success ?? (dark ? "#42c797" : "#097246"));
  const red = fg(c.error ?? (dark ? "#ed7874" : "#b52f3f"));
  const orange = fg(c.warning ?? (dark ? "#f3bb35" : "#924400"));
  const purple = fg(c.syntaxKey ?? (dark ? "#b69eff" : "#7042a6"));
  const teal = fg(dark ? "#74d7cd" : "#06696c");
  const tint = (color: string) => mix(bg, color, dark ? 0.19 : 0.105);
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
    line: shade(dark ? 0.125 : 0.096),
    edge: shade(dark ? 0.19 : 0.18),
    outline: shade(0.32),
    raised: shade(dark ? 0.1 : 0.058),
    hover: shade(dark ? 0.16 : 0.115),
    field: shade(dark ? 0.078 : 0.01),
    muted: shade(0.37),
    selection: mix(bg, blue, dark ? 0.31 : 0.21),
    terminal: term,
    "terminal-fg": termText,
    "syntax-key": purple,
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
