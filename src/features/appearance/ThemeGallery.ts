import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema as S } from "effect";
import { Button, Icon, inputStyle } from "../../components/controls.ts";
import { label } from "../../../shared/contracts.ts";
import { builtins, duplicate, Editor, Shade, Theme } from "./state.ts";
import { palette } from "./palette.ts";
import { download } from "./fields.ts";

const Props = S.Struct({
  custom: S.Array(Theme),
  light: S.String,
  dark: S.String,
  shade: Shade,
  current: S.String,
  pinned: S.Boolean,
});

const selection = { id: S.String, shade: Shade };

export const GalleryEvent = UiSchema.TaggedEnum({
  Select: selection,
  Edit: { editor: Editor },
});

const Local = UiSchema.TaggedEnum({
  Select: selection,
  Edit: { editor: Editor },
  Filter: { text: S.String },
});

const edit = (editor: Editor) => Local.Edit({ editor });

function card(h: Html.H<typeof Local.Type>, a: typeof Props.Type, t: Theme) {
  const p = palette(t);

  const shade = t.appearance,
    selected = a.pinned
      ? a.current === t.id && a.shade === shade
      : a[shade] === t.id;

  return h.button
    .class("theme-choice")
    .attrs({
      "aria-label": t.name + " " + shade,
      "aria-pressed": String(selected),
    })
    .style({
      "--preview-bg": p.bg,
      "--preview-side": p.side,
      "--preview-keyword": p["syntax-keyword"],
      "--preview-string": p["syntax-string"],
      "--preview-line": p.line,
      "--preview-fg": p.text,
      "--preview-btn": p.accent,
      "--preview-dim": p.dim,
    })
    .on("click", Local.Select({ id: t.id, shade }))
    .children(
      h.span
        .class("theme-mini")
        .attr("aria-hidden", "true")
        .children(h.i(), h.i(), h.i(), h.i(), h.i(), h.i()),
      h.span
        .class("theme-caption")
        .children(
          Icon(h, shade === "light" ? "Sun" : "Moon", 13),
          label(shade),
          selected && Icon(h, "Check", 13),
        ),
    );
}

export const ThemeGallery = Html.component({
  name: "ThemeGallery",
  restore: false,
  props: Props,
  model: S.String,
  message: Local,
  events: GalleryEvent,
}).make({
  init: () => "",
  update: ($, event) =>
    Local.is("Filter")(event) ? event.text : $.emit(event),
  view: (h, query) => {
    const a = h.props,
      shade = a.shade;

    const matches = (t: { name: string }) =>
      t.name.toLowerCase().includes(query.toLowerCase().trim());

    return h.div.class("theme-gallery").children(
      a.custom.length > 0 &&
        h.input
          .class(inputStyle)
          .attrs({
            "aria-label": "Search themes",
            placeholder: "Search themes",
            type: "search",
          })
          .value(query)
          .on("input", (e) => Local.Filter({ text: e.value })),
      !builtins.some(matches) &&
        !a.custom.some(matches) &&
        h.p("No matching themes."),
      h.div.class("theme-grid").children(
        builtins.filter(matches).map((b) =>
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
        a.custom.filter(matches).map((t) =>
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
    );
  },
});
