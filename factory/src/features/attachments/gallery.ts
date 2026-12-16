import { Component, Mount, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Schema as S } from "effect";
import {
  Attachments,
  sizeLabel,
  uploadUrl,
  type Attachment,
} from "../../../shared/uploads.ts";
import { Button, Icon } from "../../components/controls.ts";

export function download<M>(h: Html.H<M>, file: Attachment) {
  return h.a
    .class("icon-only")
    .attrs({
      href: uploadUrl(file.id) + "/download",
      download: file.name,
      title: "Download " + file.name,
      "aria-label": "Download " + file.name,
    })
    .children(Icon(h, "Download", 15));
}

const focusPreview = Mount.make("FocusPreview", {}, (node: HTMLElement) =>
  Effect.gen(function* () {
    const doc = node.ownerDocument;
    const opener = doc.activeElement;
    node.focus({ preventScroll: true });

    if (opener instanceof HTMLElement && opener.matches(".attachment-open"))
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          requestAnimationFrame(() => {
            if (opener.isConnected && doc.activeElement === doc.body)
              opener.focus({ preventScroll: true });
          });
        }),
      );

    return Component.noop;
  }),
);

const Action = UiSchema.TaggedEnum({
  Step: { delta: S.Int },
  Zoom: { zoomed: S.Boolean },
});

export const ImageGallery = Html.component({
  name: "ImageGallery",
  props: S.Struct({ images: Attachments, start: S.Int }),
  model: S.Struct({ index: S.Int, zoomed: S.Boolean }),
  message: Action,
  restore: false,
}).make({
  init: ($) => ({ index: $.props.start, zoomed: false }),
  update: ($, event) => {
    const count = $.props.images.length;

    return Action.match(event, {
      Step: ({ delta }) => ({
        index: ($.model.index + delta + count) % count,
        zoomed: false,
      }),
      Zoom: ({ zoomed }) => ({ ...$.model, zoomed }),
    });
  },
  view: (h, { index, zoomed }) => {
    const { images } = h.props;
    const file = images[index];
    const previous = Action.Step({ delta: -1 });
    const next = Action.Step({ delta: 1 });
    const toggle = Action.Zoom({ zoomed: !zoomed });
    const label = zoomed ? "Fit image" : "Zoom in";

    return h.div
      .class("attachment-preview attachment-gallery")
      .on(
        "keydown",
        (e) => {
          if (e.composing || e.ctrl || e.meta || e.alt) return;

          if (e.key === "+" || e.key === "=")
            return Action.Zoom({ zoomed: true });

          if (e.key === "-" || e.key === "0")
            return Action.Zoom({ zoomed: false });

          if (zoomed || images.length < 2 || e.shift) return;

          if (e.key === "ArrowLeft") return previous;

          if (e.key === "ArrowRight") return next;
        },
        { preventDefault: true },
      )
      .children(
        h.div
          .class("apart")
          .children(
            h.strong.attr("aria-live", "polite").children(file.name),
            h.small(sizeLabel(file.size)),
            download(h, file),
          ),
        h.button
          .class("gallery-image scroll", zoomed && "zoomed")
          .attrs({
            type: "button",
            title: label,
            "aria-label": label + " " + file.name,
          })
          .onMount(focusPreview({}))
          .on("click", toggle)
          .children(
            h.img
              .key(file.id)
              .attrs({ src: uploadUrl(file.id), alt: file.name }),
          ),
        h.div.class("line gallery-controls").children(
          images.length > 1 && [
            Button(h, {
              label: "Previous image",
              variant: "icon",
              icon: "ChevronLeft",
              shortcut: "←",
              onClick: previous,
            }),
            h.output
              .attr("aria-live", "polite")
              .children(index + 1 + " of " + images.length),
            Button(h, {
              label: "Next image",
              variant: "icon",
              icon: "ChevronRight",
              shortcut: "→",
              onClick: next,
            }),
          ],
          Button(h, {
            label,
            variant: "plain",
            icon: zoomed ? "Minimize2" : "Maximize2",
            shortcut: zoomed ? "0" : "+",
            onClick: toggle,
          }),
        ),
      );
  },
});
