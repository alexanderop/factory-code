import { Msg, set, type Model } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, Icon, Switch, inputStyle } from "../../components/controls.ts";
import { label } from "../../../shared/contracts.ts";
import { exportTheme } from "./exchange.ts";
import { palette, suitable } from "./palette.ts";
import {
  builtins,
  defaults,
  duplicate,
  extras,
  faces,
  families,
  modes,
  resolveMode,
  theme,
  type Appearance,
  type Editor,
  type Theme,
} from "./state.ts";

const change = (a: Appearance, patch: Partial<Appearance>) =>
  Msg.Appearance({ appearance: { ...a, ...patch } });

const edit = (editor: Editor) => Msg.EditTheme({ editor });

function selector<T extends string>(
  h: H,
  title: string,
  value: T,
  values: readonly T[],
  select: (key: T) => Msg,
) {
  return h.label.class("theme-field").children(
    title,
    h.select
      .class(inputStyle)
      .attr("aria-label", title)
      .value(value)
      .on("change", (e) => select(values.find((v) => v === e.value) ?? value))
      .children(
        values.map((v) =>
          h.option
            .attr("value", v)
            .selected(v === value)
            .children(v),
        ),
      ),
  );
}

function card(h: H, a: Appearance, t: Theme) {
  const p = palette(t);

  const shade = t.appearance,
    selected = theme(a, shade).id === t.id;

  return h.button
    .class("theme-choice")
    .attrs({
      "aria-label": t.name + " " + shade,
      "aria-pressed": String(selected),
    })
    .style({
      "--preview-bg": p.bg,
      "--preview-line": p.line,
      "--preview-fg": p.text,
      "--preview-btn": p.accent,
      "--preview-dim": p.dim,
    })
    .on(
      "click",
      change(a, {
        [shade]: t.id,
        mode: a.mode === "system" ? "system" : shade,
      }),
    )
    .children(
      h.span
        .class("theme-mini")
        .attr("aria-hidden", "true")
        .children(h.i(), h.i(), h.i(), h.i()),
      h.span
        .class("theme-caption")
        .children(
          Icon(h, shade === "light" ? "Sun" : "Moon", 13),
          label(shade),
          selected && Icon(h, "Check", 13),
        ),
    );
}

function download(h: H, t: Theme) {
  return h.a
    .class("icon-only")
    .attrs({
      download:
        (t.name.replace(/[^a-z0-9_-]+/gi, "-") || "palette") +
        "-" +
        t.appearance +
        ".json",
      href:
        "data:application/json;charset=utf-8," +
        encodeURIComponent(exportTheme(t)),
      title: "Export JSON",
      "aria-label": "Export " + t.name + " " + t.appearance,
    })
    .children(Icon(h, "Download", 14));
}

function controls(h: H, a: Appearance) {
  const sizes = Array.from({ length: 14 }, (_, i) => String(i + 11));

  function size(key: "chat" | "code" | "terminal", name: string) {
    return selector(h, name, String(a[key]), sizes, (value) =>
      change(a, { [key]: Number(value) }),
    );
  }

  return h.div.class("theme-controls").children(
    selector(h, "Conversation font", a.font, faces, (font) =>
      change(a, { font }),
    ),
    size("chat", "Chat size"),
    selector(h, "Code and terminal font", a.mono, families, (mono) =>
      change(a, { mono }),
    ),
    size("code", "Code size"),
    h.label.class("theme-field").children(
      "Panel animations · " + a.motion + " ms",
      h.input
        .attrs({
          type: "range",
          "aria-label": "Panel animations",
          min: "0",
          max: "400",
          step: "10",
        })
        .value(String(a.motion))
        .on("input", (e) => change(a, { motion: Number(e.value) })),
    ),
    size("terminal", "Terminal size"),
  );
}

export function appearancePanel(h: H, m: Model) {
  const a = m.appearance;
  const shade = resolveMode(a, m.systemDark);
  const current = theme(a, shade);

  return h.div.class("appearance").children(
    h.div.class("theme-line").children(
      h.div
        .class("theme-modes")
        .attrs({
          tabindex: "-1",
          role: "group",
          "aria-label": "Appearance mode",
        })
        .onMount(focus({}))
        .children(
          modes.map((mode) =>
            Button(h, {
              label: label(mode),
              icon: (
                { system: "Monitor", light: "Sun", dark: "Moon" } as const
              )[mode],
              selected: a.mode === mode,
              onClick: change(a, { mode }),
            }),
          ),
        ),
      h.small("Using " + current.name + " · " + label(shade)),
    ),
    h.p
      .class("muted")
      .children(
        "Pick a theme for each mode. System follows this device’s appearance.",
      ),
    h.div.class("theme-grid").children(
      builtins.map((b) =>
        h.div
          .key(b.id)
          .class("theme-tile")
          .children(
            h.div.class("theme-line").children(
              h.strong(b.name),
              Button(h, {
                label: "Duplicate " + b.name,
                variant: "icon",
                icon: "Plus",
                onClick: edit(duplicate(b[shade])),
              }),
            ),
            h.div
              .class("theme-pair")
              .children(card(h, a, b.light), card(h, a, b.dark)),
          ),
      ),
      a.custom.map((t) =>
        h.div
          .key(t.id)
          .class("theme-tile")
          .children(
            h.div.class("theme-line").children(
              h.strong(t.name),
              download(h, t),
              Button(h, {
                label: "Edit " + t.name,
                variant: "icon",
                icon: "Pencil",
                onClick: edit({ theme: t, original: t, source: "" }),
              }),
            ),
            h.div.class("theme-pair").children(card(h, a, t)),
          ),
      ),
    ),
    h.div.class("theme-line theme-actions").children(
      Button(h, {
        label: "Create theme",
        icon: "Plus",
        onClick: edit({
          theme: { ...current, id: "", name: "" },
          original: null,
          source: "",
        }),
      }),
      Button(h, {
        label: "Duplicate current",
        variant: "plain",
        onClick: edit(duplicate(current)),
      }),
      download(h, current),
    ),
    h.h4("Text and motion"),
    controls(h, a),
    h.div.class("theme-line").children(
      h.strong("Render math"),
      Switch(h, {
        label: "Render math",
        checked: !!a.math,
        disabled: false,
        onToggle: () => change(a, { math: !a.math }),
      }),
    ),
    h.small(
      "Typeset TeX formulas in replies and Markdown previews on this device.",
    ),
    h.div.class("theme-line").children(
      h.small("Uses installed fonts and respects reduced motion."),
      Button(h, {
        label: "Restore defaults",
        variant: "plain",
        onClick: change(a, { ...defaults, custom: a.custom }),
      }),
    ),
  );
}

const titles = {
  canvas: "Canvas",
  accent: "Accent",
  foreground: "Text",
  sidebar: "Sidebar",
  surface: "Cards",
  terminalBackground: "Terminal background",
  terminalForeground: "Terminal text",
  success: "Success",
  error: "Error",
  warning: "Warning",
  syntaxKey: "YAML keys",
  syntaxString: "YAML strings",
  syntaxKeyword: "YAML keywords",
};

type Color = keyof typeof titles;

export function themeEditor(h: H, m: Model) {
  const e = m.themeEditor;

  if (!e) return h.p("Choose a theme to edit.");

  const t = e.theme,
    p = palette(t);

  const update = (patch: Partial<Theme>) =>
    edit({ ...e, theme: { ...t, ...patch } });

  const values = {
    canvas: t.canvas,
    accent: t.accent,
    foreground: p.text,
    sidebar: p.side,
    surface: p.card,
    terminalBackground: p.terminal,
    terminalForeground: p["terminal-fg"],
    success: p.green,
    error: p.red,
    warning: p.orange,
    syntaxKey: p["syntax-key"],
    syntaxString: p["syntax-string"],
    syntaxKeyword: p["syntax-keyword"],
    ...t.colors,
  };

  function well(key: Color) {
    return h.label.class("theme-well").children(
      h.input
        .attrs({ type: "color", "aria-label": titles[key] })
        .value(values[key])
        .on("input", (ev) =>
          key === "canvas" || key === "accent"
            ? update({ [key]: ev.value })
            : update({ colors: { ...t.colors, [key]: ev.value } }),
        ),
      h.span.children(titles[key], h.code(values[key])),
    );
  }

  return h.div.class("appearance").children(
    h.div
      .class("theme-preview")
      .style({ background: p.bg, color: p.text })
      .children(
        h.div
          .style({ background: p.side })
          .children(Icon(h, "PanelLeft"), h.strong(t.name || "My theme")),
        h.div.children(
          h.small
            .style({ color: p.dim })
            .children("Preview · " + label(t.appearance)),
          h.p("Review the latest changes"),
          h.code.style({ color: p.green }).children("✓ All checks passed"),
          h.span
            .style({ background: p.accent, color: p["on-accent"] })
            .children("Continue"),
        ),
      ),
    h.div.class("theme-name").children(
      h.label.class("theme-field").children(
        "Theme name",
        h.input
          .class(inputStyle)
          .attrs({ "aria-label": "Theme name", maxlength: "48" })
          .value(t.name)
          .on("input", (ev) => update({ name: ev.value.slice(0, 48) })),
      ),
      selector(
        h,
        "Theme mode",
        t.appearance,
        ["dark", "light"],
        (appearance) => {
          const base = theme(m.appearance, appearance);

          return update({ appearance, canvas: base.canvas, colors: {} });
        },
      ),
    ),
    h.div.class("theme-wells").children(well("canvas"), well("accent")),
    h.details.class("theme-details").children(
      h.summary("Additional colors"),
      h.div.class("theme-wells").children(extras.map(well)),
      Button(h, {
        label: "Derive colors from canvas",
        variant: "plain",
        onClick: update({ colors: {} }),
      }),
    ),
    !suitable(t) &&
      h.p
        .class("error")
        .children(
          "Choose dark backgrounds for dark mode or pale ones for light mode.",
        ),
    h.p
      .class("muted")
      .children(
        "Low-contrast text is adjusted for readability. Changing the mode resets additional colors.",
      ),
    h.details.class("theme-details").children(
      h.summary("Import JSON"),
      h.p(
        "Choose a Factory Code palette, T3 theme or VS Code color theme. Only supported colors are imported. Saving creates a new theme.",
      ),
      h.input.attrs({
        id: "theme-file",
        type: "file",
        accept: ".json,application/json",
        "aria-label": "Choose theme file",
      }),
      h.textarea
        .class(inputStyle)
        .attrs({
          "aria-label": "Theme JSON",
          placeholder: "Or paste theme JSON here",
          maxlength: "1000000",
        })
        .value(e.source)
        .on("input", (ev) => edit({ ...e, source: ev.value })),
      Button(h, {
        label: "Load palette",
        disabled: !e.source.trim(),
        onClick: Msg.ImportTheme({ source: e.source, error: "" }),
      }),
    ),
    h.div.class("theme-line theme-actions").children(
      Button(h, {
        label: "Save and apply",
        variant: "primary",
        onClick: Msg.CommitTheme(),
      }),
      Button(h, {
        label: "Cancel",
        onClick: Msg.EditTheme({ editor: null }),
      }),
      download(h, t),
      e.original &&
        Button(h, {
          label: "Remove",
          variant: "plain",
          onClick: set("modal", "Remove theme"),
        }),
    ),
  );
}
