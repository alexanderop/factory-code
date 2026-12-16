import { Component, Mount } from "@effect/ui";
import { Effect } from "effect";
import { Msg } from "../../app/model.ts";

export const revealTab = Mount.make(
  "RevealBrowserTab",
  {},
  (node: HTMLElement) =>
    Effect.sync(() => {
      node.closest(".preview-tab")?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });

      return Component.noop;
    }),
);

export const selectInput = Mount.make(
  "BrowserInput",
  {},
  (node: HTMLInputElement) =>
    Effect.gen(function* () {
      const select = () =>
        queueMicrotask(() => {
          if (node.ownerDocument.activeElement === node) node.select();
        });

      node.addEventListener("focus", select);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => node.removeEventListener("focus", select)),
      );
      node.focus();

      return Component.noop;
    }),
);

// Capture within the panel before the viewport forwards keys to the remote page.
export function browserNavigation(
  panel: HTMLElement,
  signal: AbortSignal,
  emit: (msg: Msg) => void,
) {
  function key(event: KeyboardEvent) {
    const target = event.target;

    if (
      !(target instanceof HTMLElement) ||
      event.defaultPrevented ||
      event.isComposing ||
      event.shiftKey ||
      event.altKey
    )
      return;

    if (event.metaKey || event.ctrlKey) {
      const key = event.key.toLowerCase();

      if (key !== "l" && key !== "f") return;

      const field = panel.querySelector<HTMLInputElement>(
        key === "l" ? ".preview-address" : ".preview-find",
      );

      if (field) {
        field.focus();
        field.select();
      } else if (key === "f") {
        panel.querySelector<HTMLButtonElement>(".preview-find-toggle")?.click();
      }
    } else if (event.key === "Escape") {
      if (target.matches(".preview-address")) {
        emit(Msg.PreviewEdit({ patch: { address: null, creating: false } }));
      } else if (panel.querySelector(".preview-find")) {
        emit(Msg.PreviewEdit({ patch: { drawer: "", text: "" } }));
      } else if (panel.querySelector(".preview-stage.picking")) {
        emit(Msg.PreviewEdit({ patch: { picking: false, region: false } }));
      } else return;
      panel.querySelector<HTMLCanvasElement>("canvas:not([hidden])")?.focus();
    } else if (target.matches(".preview-tab .plain")) {
      const tabs = Array.from(
        panel.querySelectorAll<HTMLButtonElement>(".preview-tab .plain"),
      );

      const index = tabs.findIndex((tab) => tab === target);

      const next = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];

      if (next === undefined) return;
      tabs[next].focus();

      if (index !== next) tabs[next].click();
    } else return;

    event.preventDefault();
    event.stopPropagation();
  }

  panel.addEventListener("keydown", key, { signal, capture: true });
}
