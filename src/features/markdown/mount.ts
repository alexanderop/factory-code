import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S } from "effect";

export const decorate = Mount.make(
  "MarkdownDecoration",
  {
    args: {
      text: S.String,
      language: S.String,
      math: S.Boolean,
      display: S.Boolean,
      original: S.String,
    },
  },
  (node: HTMLElement, { text, language, math, display, original }) =>
    Effect.promise(async () => {
      node.textContent = original;

      try {
        if (math && text.length <= 8192) {
          const { render } = await import("./formula.ts");
          render(node, text, display);
        } else if (
          !math &&
          text.length <= 32000 &&
          /^[a-z0-9+-]{1,24}$/.test(language)
        ) {
          const { color } = await import("./syntax.ts");
          color(node, language);
        }
      } catch {
        node.textContent = original;
      }

      return Component.noop;
    }),
);

export const jump = Mount.make(
  "MarkdownFootnote",
  { args: { id: S.String } },
  (node: HTMLElement, { id }) =>
    Effect.gen(function* () {
      const go = (event: Event) => {
        event.preventDefault();
        const target = document.getElementById(id);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "center" });
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => node.addEventListener("click", go)),
        () => Effect.sync(() => node.removeEventListener("click", go)),
      );

      return Component.noop;
    }),
);
