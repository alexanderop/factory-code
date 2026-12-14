import { defaults, resolveMode, theme, type Appearance } from "./state.ts";
import { palette, typography } from "./palette.ts";

function resolve(settings: Appearance, systemDark: boolean) {
  const shade = resolveMode(settings, systemDark);
  const current = theme(settings, shade);

  return {
    shade,
    colors: palette(current),
    fonts: typography(settings),
    terminal: settings.terminal,
    id: current.id,
  };
}

type Style = ReturnType<typeof resolve>;

let active = resolve(defaults, true);
const listeners = new Set<(style: Style) => void>();
export const currentStyle = () => active;

export function subscribeStyle(listener: (style: Style) => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

// The recipient is sandboxed with an opaque origin. Send only public display
// values, never the saved palette document, custom name or workspace data.
export function styleCard(frame: HTMLIFrameElement) {
  const c = active.colors;
  frame.contentWindow?.postMessage(
    {
      type: "factory-colors",
      shade: active.shade,
      colors: {
        background: c.card,
        foreground: c.text,
        muted: c.dim,
        "muted-foreground": c.dim,
        card: c.raised,
        border: c.edge,
        accent: c.accent,
        primary: c.blue,
        success: c.green,
        warning: c.orange,
        destructive: c.red,
        "chart-1": c.blue,
        "chart-2": c.green,
        "chart-3": c.orange,
        "chart-4": c.purple,
        "chart-5": c.red,
        "chart-6": c.teal,
      },
    },
    "*",
  );
}

export function apply(settings: Appearance, systemDark: boolean) {
  active = resolve(settings, systemDark);
  const root = document.documentElement;
  root.dataset.theme = active.id;
  root.dataset.appearance = active.shade;
  root.style.colorScheme = active.shade;

  for (const [key, value] of Object.entries({
    ...active.colors,
    ...active.fonts,
  }))
    root.style.setProperty("--" + key, value);

  document
    .querySelectorAll<HTMLIFrameElement>(".html-preview iframe")
    .forEach(styleCard);

  for (const listener of listeners) listener(active);
}
