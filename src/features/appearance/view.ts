import { Decorations } from "./Decorations.ts";
import { ThemeEditor } from "./ThemeEditor.ts";
import { Msg, projectOf, type Model } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, Switch } from "../../components/controls.ts";
import { label } from "../../../shared/contracts.ts";
import { selector, download } from "./fields.ts";
import { ThemeGallery } from "./ThemeGallery.ts";
import {
  activeTheme,
  defaults,
  duplicate,
  faces,
  families,
  modes,
  theme,
  type Appearance,
  type Editor,
} from "./state.ts";

const change = (a: Appearance, patch: Partial<Appearance>) =>
  Msg.Appearance({ appearance: { ...a, ...patch } });

const edit = (editor: Editor) => Msg.EditTheme({ editor });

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
  const project = projectOf(m);
  const current = activeTheme(a, m.systemDark, project.id);
  const shade = current.appearance;
  const pinned = !!a.projects?.[project.id];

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
          !pinned &&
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
    h.div.class("theme-line project-theme").children(
      h.span("Use a separate theme for " + project.name),
      Switch(h, {
        label: "Project theme",
        checked: pinned,
        disabled: false,
        onToggle: () =>
          change(a, {
            projects: pinned
              ? Object.fromEntries(
                  Object.entries(a.projects ?? {}).filter(
                    ([id]) => id !== project.id,
                  ),
                )
              : { ...a.projects, [project.id]: { id: current.id, shade } },
          }),
      }),
    ),
    h.p
      .class("muted")
      .children(
        pinned
          ? "Theme choices now apply only to this project."
          : "Pick a theme for each mode. System follows this device’s appearance.",
      ),
    ThemeGallery(h, {
      key: "gallery",
      props: {
        custom: a.custom,
        light: theme(a, "light").id,
        dark: theme(a, "dark").id,
        shade,
        current: current.id,
        pinned,
      },
      onEmit: {
        Select: ({ id, shade }) =>
          change(
            a,
            pinned
              ? { projects: { ...a.projects, [project.id]: { id, shade } } }
              : { [shade]: id, mode: a.mode === "system" ? "system" : shade },
          ),
        Edit: ({ editor }) => edit(editor),
      },
    }),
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
      m.desktop &&
        Button(h, {
          label: "VS Code themes",
          onClick: edit({
            ...duplicate(current),
            importing: true,
            installed: true,
          }),
        }),
      Button(h, {
        label: "Import theme",
        variant: "plain",
        onClick: edit({ ...duplicate(current), importing: true }),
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
    Decorations(h, {
      key: "decorations",
      props: {
        css: a.css ?? "",
        hasImage: !!a.background,
        opacity: a.opacity ?? 15,
      },
      onEmit: {
        Picture: ({ source }) => {
          const { background: _, ...rest } = a;

          return Msg.Appearance({
            appearance: source ? { ...rest, background: source } : rest,
          });
        },
        Styles: ({ css }) => change(a, { css }),
        Opacity: ({ value }) => change(a, { opacity: value }),
      },
    }),
    h.div.class("theme-line").children(
      h.small("Uses installed fonts and respects reduced motion."),
      Button(h, {
        label: "Restore defaults",
        variant: "plain",
        onClick: Msg.Appearance({
          appearance: { ...defaults, custom: a.custom },
        }),
      }),
    ),
  );
}

export function themeEditor(h: H, m: Model) {
  if (!m.themeEditor) return h.p("Choose a theme to edit.");

  return ThemeEditor(h, {
    key: "editor",
    props: { initial: m.themeEditor },
    onEmit: {
      Cancel: () => Msg.EditTheme({ editor: null }),
      Save: ({ editor, id }) => Msg.CommitTheme({ editor, id }),
      Remove: ({ original }) => Msg.RemoveTheme({ original }),
    },
  });
}
