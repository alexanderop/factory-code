import { Component, Mount } from "@effect/ui";
import { Effect, Schema, Stream } from "effect";
import { promptEvents } from "./bridge.ts";
import type { H } from "../../app/ui.ts";

const args = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  titles: Schema.Record(Schema.String, Schema.String),
  hint: Schema.String,
  suggestion: Schema.optionalKey(Schema.String),
  locked: Schema.Boolean,
  queue: Schema.Boolean,
  queueing: Schema.Boolean,
  recalling: Schema.Boolean,
});

export type PromptArgs = typeof args.Type;

let cached: typeof import("./editor.ts") | undefined;

const promptMount = Mount.make(
  "MarkdownPrompt",
  { args },
  (node: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      cached ??= yield* Effect.promise(() => import("./editor.ts"));
      const { createPrompt } = cached;

      const editor = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createPrompt(node, initial, (msg) => {
            if (node.isConnected) promptEvents.get(node.ownerDocument)?.(msg);
          }),
        ),
        (editor) => Effect.sync(() => editor.destroy()),
      );

      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => editor.update(next)),
      );

      return Component.noop;
    }),
);

export function promptEditor(h: H, props: PromptArgs) {
  return h.div
    .key("markdown/" + props.id)
    .class("prompt-editor", props.queue && "input queue-editor")
    .attrs({
      "data-placeholder": props.hint,
      "data-empty": String(!props.text),
    })
    .onMount(promptMount(props));
}
