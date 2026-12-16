import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema as S } from "effect";
import { Button, inputStyle } from "../../components/controls.ts";
import {
  Editor,
  Theme,
  densities,
  ansi,
  extras,
  type ColorKey,
} from "./state.ts";
import { palette, suitable, fields } from "./palette.ts";
import { readTheme } from "./exchange.ts";
import { selector, download } from "./fields.ts";
import { Edit, importEvents } from "./imports.ts";
import { previewStyle } from "./runtime.ts";

const events = UiSchema.TaggedEnum({
  Save: { editor: Editor, id: S.String },
  Cancel: {},
  Remove: { original: Theme },
});

const model = S.Struct({
  editor: Editor,
  choices: S.Array(Theme),
  choice: S.Int,
  error: S.String,
  desktop: S.Boolean,
  remove: S.Boolean,
});

const props = S.Struct({ initial: Editor });

const names: Partial<Record<ColorKey | "canvas" | "accent", string>> = {
  foreground: "Text",
  surface: "Cards",
  terminalForeground: "Terminal text",
  syntaxKey: "YAML keys",
  syntaxString: "YAML strings",
  syntaxKeyword: "YAML keywords",
  message: "Message bubble",
  running: "Running stage",
};

function title(key: ColorKey | "canvas" | "accent") {
  return (
    names[key] ??
    key[0].toUpperCase() +
      key.slice(1).replace(/[A-Z]/g, (c) => " " + c.toLowerCase())
  );
}

function imported(theme: Theme): Editor {
  return { theme, original: null, source: "", importing: true };
}

export const ThemeEditor = Html.component({
  name: "ThemeEditor",
  props,
  model,
  message: Edit,
  events,
  restore: false,
}).make({
  init: ($) => ({
    editor: $.props.initial,
    choices: [],
    choice: 0,
    error: "",
    desktop: false,
    remove: false,
  }),
  update: ($, event) => {
    const m = $.model;

    return Edit.match(event, {
      Change: (event) => {
        return { ...m, editor: event.editor, error: "" };
      },
      Problem: (event) => {
        return { ...m, error: event.error };
      },
      Desktop: (event) => {
        return { ...m, desktop: event.available };
      },
      Receive: (event) => {
        return event.themes.length
          ? {
              ...m,
              choices: event.themes,
              choice: 0,
              editor: imported(event.themes[0]),
              remove: false,
              error: "",
            }
          : m;
      },
      Pick: (event) => {
        return m.choices[event.index]
          ? {
              ...m,
              choice: event.index,
              editor: imported(m.choices[event.index]),
              error: "",
            }
          : m;
      },
      Load: () => {
        const result = readTheme(m.editor.source);

        return S.is(S.String)(result)
          ? { ...m, error: result }
          : {
              ...m,
              choices: [],
              remove: false,
              editor: imported(result),
              error: "",
            };
      },
      Save: (event) => {
        return $.emit(events.Save({ editor: m.editor, id: event.id }));
      },
      Cancel: () => {
        return $.emit(events.Cancel());
      },
      Confirm: (event) => {
        return { ...m, remove: event.remove };
      },
      Remove: () => {
        return m.remove && m.editor.original
          ? $.emit(events.Remove({ original: m.editor.original }))
          : m;
      },
    });
  },
  view: (h, m) => {
    const e = m.editor,
      t = e.theme,
      p = palette(t);

    const update = (patch: Partial<Theme>) =>
      Edit.Change({ editor: { ...e, theme: { ...t, ...patch } } });

    function well(key: ColorKey | "canvas" | "accent") {
      const value =
        key === "canvas" || key === "accent"
          ? t[key]
          : (t.colors[key] ?? p[fields[key]]);

      return h.label
        .key(key)
        .class("theme-well")
        .children(
          h.input
            .attrs({ type: "color", "aria-label": title(key) })
            .value(value)
            .on("input", (ev) =>
              key === "canvas" || key === "accent"
                ? update({ [key]: ev.value })
                : update({ colors: { ...t.colors, [key]: ev.value } }),
            ),
          h.span.children(title(key), h.code(value)),
        );
    }

    const group = (label: string, keys: readonly ColorKey[]) =>
      h.details
        .class("theme-details")
        .children(
          h.summary(label),
          h.div.class("theme-wells").children(keys.map(well)),
        );

    const terminal = (key: ColorKey) =>
      key.startsWith("terminal") || ansi.some((k) => k === key);

    const range = (
      name: string,
      key: "leading" | "radius",
      value: number,
      min: number,
      max: number,
    ) =>
      h.label.class("theme-field").children(
        name + " · " + (key === "radius" ? value * 10 : value) + "%",
        h.input
          .attrs({
            type: "range",
            "aria-label": name,
            min: String(min),
            max: String(max),
          })
          .value(String(value))
          .on("input", (ev) => update({ [key]: Number(ev.value) })),
      );

    return h.div
      .class("appearance studio-theme")
      .onMount(importEvents({ installed: !!h.props.initial.installed }))
      .children(
        h.div
          .class("theme-preview")
          .onMount(previewStyle({ theme: t }))
          .style({ background: p.bg, color: p.text })
          .children(
            h.div
              .style({ background: p.side })
              .children(h.strong(t.name || "My theme")),
            h.div.children(
              h.small(
                suitable(t) ? "Live workspace preview" : "Preview paused",
              ),
              h.p("Review the latest changes"),
              h.code.style({ color: p.green }).children("✓ All checks passed"),
              h.span
                .style({ background: p.accent, color: p["on-accent"] })
                .children("Continue"),
            ),
          ),
        h.details
          .class("theme-details")
          .attr("open", e.importing ? "" : undefined)
          .children(
            h.summary(e.importing ? "Import theme" : "Import JSON"),
            h.p(
              "Choose a Factory Code palette, T3 theme, VS Code JSON, JSONC or VSIX. Imports create a new theme.",
            ),
            m.desktop &&
              !h.props.initial.installed &&
              h.button
                .class("btn")
                .attrs({ type: "button", "data-installed": "true" })
                .children("Browse installed VS Code themes"),
            h.input.attrs({
              type: "file",
              accept: ".json,.jsonc,.vsix,application/json",
              "aria-label": "Choose theme file",
            }),
            h.props.initial.installed &&
              !m.choices.length &&
              !m.error &&
              h.small(
                "Select a local file or choose an installed theme when discovery completes.",
              ),
            m.choices.length > 1 &&
              selector(
                h,
                "Theme variant",
                String(m.choice),
                m.choices.map((_, i) => String(i)),
                (i) => Edit.Pick({ index: Number(i) }),
                (i) => m.choices[Number(i)].name,
              ),
            h.textarea
              .class(inputStyle)
              .attrs({
                "aria-label": "Theme JSON",
                placeholder: "Or paste theme JSON here",
                maxlength: "1000000",
              })
              .value(e.source)
              .on("input", (ev) =>
                Edit.Change({ editor: { ...e, source: ev.value } }),
              ),
            Button(h, {
              label: "Load palette",
              disabled: !e.source.trim(),
              onClick: Edit.Load(),
            }),
          ),
        m.error && h.p.class("error").attr("role", "alert").children(m.error),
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
            ["dark", "light"] as const,
            (appearance) => update({ appearance }),
          ),
        ),
        h.div.class("theme-wells").children(well("canvas"), well("accent")),
        !suitable(t) &&
          h.p
            .class("error")
            .children(
              "Choose dark surfaces for dark mode or pale surfaces for light mode.",
            ),
        group(
          "Additional colors",
          extras.filter((k) => !terminal(k) && !k.startsWith("syntax")),
        ),
        group(
          "Syntax highlighting",
          extras.filter((k) => k.startsWith("syntax")),
        ),
        group("Terminal and ANSI colors", extras.filter(terminal)),
        h.details.class("theme-details").children(
          h.summary("Layout and typography"),
          h.div.class("theme-controls").children(
            selector(
              h,
              "Density",
              t.density ?? "Comfortable",
              densities,
              (density) => update({ density }),
            ),
            range("Corner radius", "radius", t.radius ?? 10, 0, 20),
            range("Line height", "leading", t.leading ?? 160, 120, 200),
          ),
        ),
        Button(h, {
          label: "Derive colors from canvas",
          variant: "plain",
          onClick: update({ colors: {} }),
        }),
        h.small("Low-contrast colors are adjusted for readability."),
        h.div.class("theme-line theme-actions").children(
          h.button
            .class("btn primary theme-save")
            .attrs({ type: "button" })
            .on("click", () =>
              Edit.Save({ id: "custom-" + crypto.randomUUID() }),
            )
            .children("Save and apply"),
          Button(h, { label: "Cancel", onClick: Edit.Cancel() }),
          download(h, t),
          e.original &&
            Button(h, {
              label: "Remove",
              variant: "plain",
              onClick: Edit.Confirm({ remove: true }),
            }),
        ),
        m.remove &&
          h.div.class("theme-line").children(
            h.p("Remove this theme and its project assignments?"),
            Button(h, {
              label: "Keep theme",
              onClick: Edit.Confirm({ remove: false }),
            }),
            Button(h, { label: "Remove theme", onClick: Edit.Remove() }),
          ),
      );
  },
});
