import { Component, Mount } from "@effect/ui";
import { Effect } from "effect";
import { Icon } from "../components/Icon.ts";
import { Msg, set, type Model } from "./model.ts";
import { focus, type H } from "./ui.ts";

// The composer stays mounted but inert while the picker is open. If a
// different draft mounts, its editor manages its own focus.
export const restoreDraftFocus = Mount.make(
  "RestoreDraftFocus",
  {},
  (node: HTMLElement) =>
    Effect.gen(function* () {
      const doc = node.ownerDocument;

      const field = doc.querySelector<HTMLElement>(
        'main .composer .message-input:is(textarea:enabled, [contenteditable="true"])',
      );

      if (field)
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            requestAnimationFrame(() => {
              if (
                field.isConnected &&
                !field.closest("[inert]") &&
                doc.activeElement === doc.body
              )
                field.focus({ preventScroll: true });
            });
          }),
        );

      return Component.noop;
    }),
);

export const pickerFrame = (h: H, className = "") =>
  h.div.class("project-picker", className).onMount(restoreDraftFocus({}));

export const reveal = Mount.make("RevealPickerRow", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.scrollIntoView({ block: "nearest" });

    return Component.noop;
  }),
);

export function movePicker(active: number, count: number, up: boolean) {
  if (up) return active <= 0 ? count - 1 : active - 1;

  return (active + 1) % count;
}

export function pickerFooter(h: H, back = false) {
  return h.div
    .class("palette-footer")
    .children(
      h.span(
        h.kbd(Icon(h, "ArrowUp", 12)),
        h.kbd(Icon(h, "ArrowDown", 12)),
        "Navigate",
      ),
      h.span(h.kbd("Enter"), "Select"),
      back && h.span(h.kbd("Backspace"), "Back"),
      h.span(h.kbd("Esc"), "Close"),
    );
}

export function pickerInput(
  h: H,
  m: Model,
  {
    id,
    label,
    placeholder,
    active,
    count,
    select,
  }: {
    id: string;
    label: string;
    placeholder: string;
    active: number;
    count: number;
    select: (index: number) => Msg;
  },
) {
  return h.input
    .key(id + "-search")
    .onMount(focus({}))
    .attrs({
      "aria-label": label,
      "aria-controls": id + "-results",
      "aria-autocomplete": "list",
      autocomplete: "off",
      spellcheck: "false",
      placeholder,
    })
    .attr("aria-activedescendant", active >= 0 ? id + "-" + active : undefined)
    .value(m.query)
    .on("input", (e) => set("query", e.value))
    .on(
      "keydown",
      (e) => {
        if (e.composing || e.ctrl || e.meta || e.alt || e.shift || active < 0)
          return;

        if (e.key === "Enter") return select(active);

        if (e.key === "ArrowUp" || e.key === "ArrowDown")
          return Msg.FocusPicker({
            index: movePicker(active, count, e.key === "ArrowUp"),
          });

        return;
      },
      { preventDefault: true },
    );
}
