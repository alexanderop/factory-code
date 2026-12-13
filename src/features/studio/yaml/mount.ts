import { Mount } from "@effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { Msg } from "../../../app/model.ts";

const args = Schema.Struct({
  source: Schema.String,
  busy: Schema.Boolean,
  workers: Schema.Array(
    Schema.Struct({ id: Schema.String, role: Schema.String }),
  ),
});

export type EditorArgs = typeof args.Type;

export const yamlEditor = Mount.makeStream(
  "FactoryYaml",
  { args },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<Msg>(
      Effect.fnUntraced(function* (queue) {
        const { createEditor } = yield* Effect.promise(
          () => import("./editor.ts"),
        );

        const editor = yield* Effect.acquireRelease(
          Effect.sync(() =>
            createEditor(node, initial, (source) =>
              Queue.offerUnsafe(queue, Msg.ChangeSource({ source })),
            ),
          ),
          (editor) => Effect.sync(() => editor.destroy()),
        );

        yield* Stream.runForEach(changes, (args) =>
          Effect.sync(() => editor.update(args)),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
