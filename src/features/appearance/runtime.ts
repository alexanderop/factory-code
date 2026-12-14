import { Component, Mount } from "@effect/ui";
import { Effect, Stream, Schema as S } from "effect";
import { customRules } from "./custom.ts";
import { defaults, activeTheme, Appearance, Theme } from "./state.ts";
import { palette, typography, suitable } from "./palette.ts";

function themeStyle(current: Theme) {
  const density = { Compact: 0.78, Spacious: 1.25, Comfortable: 1 }[
    current.density ?? "Comfortable"
  ];

  return {
    id: current.id,
    shade: current.appearance,
    colors: palette(current),
    ansi: current.colors,
    layout: {
      density: String(density),
      "corner-scale": String((current.radius ?? 10) / 10),
      "chat-leading": String((current.leading ?? 160) / 100),
    },
  };
}

function resolve(settings: Appearance, systemDark: boolean, project = "") {
  return {
    ...themeStyle(activeTheme(settings, systemDark, project)),
    fonts: {
      ...typography(settings),
      "workspace-background": settings.background
        ? 'url("' + settings.background + '")'
        : "none",
      "workspace-opacity": String((settings.opacity ?? 15) / 100),
    },
    css: settings.css ?? "",
    terminal: settings.terminal,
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

// Render state only. The workspace owns saved preferences and the editor owns
// its draft. Removing the editor always restores the latest committed style.
let committed = active;
let preview: ReturnType<typeof themeStyle> | undefined;

function apply(settings: Appearance, systemDark: boolean, project = "") {
  committed = resolve(settings, systemDark, project);
  render();
}

function render() {
  const next = preview
    ? { ...committed, ...preview, id: "preview" }
    : committed;

  if (active === next) return;
  const previous = active;
  active = next;
  const root = document.documentElement;
  root.dataset.theme = active.id;
  root.dataset.appearance = active.shade;
  root.style.colorScheme = active.shade;

  for (const [key, value] of Object.entries({
    ...active.colors,
    ...active.fonts,
    ...active.layout,
  }))
    if (root.style.getPropertyValue("--" + key) !== value)
      root.style.setProperty("--" + key, value);

  if (previous.css !== active.css) {
    document.getElementById("appearance-rules")?.remove();

    if (active.css) {
      const style = document.createElement("style");
      style.id = "appearance-rules";

      try {
        style.textContent = customRules(active.css);
        document.head.append(style);
      } catch {
        /* Ignore invalid stored rules. */
      }
    }
  }

  document
    .querySelectorAll<HTMLIFrameElement>(".html-preview iframe")
    .forEach(styleCard);

  for (const listener of listeners) listener(active);
}

export const workspaceStyle = Mount.make(
  "WorkspaceStyle",
  {
    args: {
      appearance: Appearance,
      systemDark: S.Boolean,
      project: S.String,
    },
  },
  (_node: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      const sync = (args: typeof initial) =>
        apply(args.appearance, args.systemDark, args.project);

      sync(initial);
      yield* Stream.runForEach(changes, (args) =>
        Effect.sync(() => sync(args)),
      );

      return Component.noop;
    }),
);

export const previewStyle = Mount.make(
  "PreviewStyle",
  { args: { theme: Theme } },
  (_node: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      const show = (t?: Theme) => {
        preview = t && suitable(t) ? themeStyle(t) : undefined;
        render();
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => show(initial.theme)),
        () => Effect.sync(() => show()),
      );
      yield* Stream.runForEach(changes, (args) =>
        Effect.sync(() => show(args.theme)),
      );

      return Component.noop;
    }),
);
