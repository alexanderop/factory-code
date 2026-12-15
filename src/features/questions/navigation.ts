import { Component, Mount } from "@effect/ui";
import { Effect } from "effect";
import { movePicker } from "../../app/picker.ts";

export const questionNavigation = Mount.make(
  "QuestionNavigation",
  {},
  (card: HTMLElement) =>
    Effect.gen(function* () {
      const controller = new AbortController();
      const { signal } = controller;

      yield* Effect.addFinalizer(() => Effect.sync(() => controller.abort()));

      // The sticky footer can wrap after a resize. Reserve its measured
      // height and recheck focus even if the field was already visible.
      const panel = card.closest<HTMLElement>(".question-panel");

      const reveal = () => {
        if (!panel) return;
        const footer = card.querySelector(".question-actions");
        const active = document.activeElement;

        if (!footer) return;
        panel.style.scrollPaddingBottom = footer.clientHeight + 8 + "px";

        if (
          active instanceof HTMLElement &&
          card.contains(active) &&
          !footer.contains(active)
        )
          active.scrollIntoView({ block: "nearest", inline: "nearest" });
      };

      const observer = new ResizeObserver(reveal);

      if (panel) observer.observe(panel);
      observer.observe(card);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => observer.disconnect()),
      );
      card.addEventListener("focusin", reveal, { signal });

      if (
        card.closest(".focused-questions") &&
        document.activeElement === document.body
      )
        card.querySelector("summary")?.focus({ preventScroll: true });
      card.addEventListener(
        "click",
        (event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('[data-custom="true"]')
          )
            card.querySelector("textarea")?.focus();
        },
        { signal },
      );

      // Move focus off the outgoing page before its controls are removed.
      card.addEventListener(
        "click",
        (event) => {
          if (!(
            event.target instanceof Element &&
            event.target.closest(".question-nav")
          ))
            return;
          const heading = card.querySelector("summary");

          heading?.focus({ preventScroll: true });
          heading?.scrollIntoView({ block: "start" });
        },
        { capture: true, signal },
      );

      card.addEventListener(
        "keydown",
        (event) => {
          const { target, key } = event;

          if (
            event.defaultPrevented ||
            event.isComposing ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            !card.hasAttribute("open") ||
            !(target instanceof HTMLElement) ||
            !target.matches(".question-heading,.question-option,.question-nav")
          )
            return;

          const options = Array.from(
            card.querySelectorAll<HTMLButtonElement>(
              ".question-option:enabled",
            ),
          );

          if (/^[1-9]$/.test(key)) {
            const option = options[Number(key) - 1];

            if (!option || event.repeat) return;
            event.preventDefault();
            option.focus();
            option.click();

            return;
          }

          if (key !== "ArrowDown" && key !== "ArrowUp") return;

          if (!options.length || target.matches(".question-nav")) return;
          const current = options.findIndex((option) => option === target);

          const next = movePicker(current, options.length, key === "ArrowUp");

          event.preventDefault();
          options[next].focus();
        },
        { signal },
      );

      return Component.noop;
    }),
);
