import { Component, Mount } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Schema as S, Stream, Queue } from "effect";
import {
  documentKind,
  documentLimit,
  WorkspaceDocument,
} from "../../../shared/documents.ts";
import { fetchDocument } from "../viewer/binary.ts";
import { readerFor } from "../viewer/readers.ts";

const display = Mount.make(
  "FilePreview",
  { args: { source: S.Union([S.instanceOf(File), WorkspaceDocument]) } },
  (node: HTMLElement, { source }) =>
    Effect.gen(function* () {
      const controller = yield* Effect.acquireRelease(
        Effect.sync(() => new AbortController()),
        (c) => Effect.sync(() => c.abort()),
      );

      const name = source instanceof File ? source.name : source.path;

      const file = yield* Effect.tryPromise(async () =>
        source instanceof File
          ? source
          : fetchDocument(source, controller.signal, "Media"),
      ).pipe(Effect.catch(() => Effect.succeed(null)));

      if (!file || file.size > documentLimit) {
        node.textContent = "Cannot open file. Choose a file up to 64 MiB.";

        return Component.noop;
      }

      if (documentKind(name) === "media") {
        const url = yield* Effect.acquireRelease(
          Effect.sync(() => URL.createObjectURL(file)),
          (u) => Effect.sync(() => URL.revokeObjectURL(u)),
        );

        const el = /\.(mp4|webm|mov|ogv)$/i.test(name)
          ? document.createElement("video")
          : /\.(mp3|wav|ogg|flac|m4a)$/i.test(name)
            ? document.createElement("audio")
            : document.createElement("img");

        if (el instanceof HTMLImageElement) el.alt = name;
        else el.controls = true;
        el.onerror = () => {
          node.textContent = "Unsupported or damaged media.";
        };

        el.src = url;
        node.replaceChildren(el);
      } else {
        const bytes = yield* Effect.tryPromise(() =>
          file.slice(0, 4 * 1024 * 1024).arrayBuffer(),
        ).pipe(Effect.catch(() => Effect.succeed(null)));

        try {
          if (!bytes) throw Error();

          const value = new TextDecoder("utf8", { fatal: true }).decode(bytes, {
            stream: file.size > bytes.byteLength,
          });

          if (value.includes("\0")) throw Error();
          node.textContent =
            value + (file.size > bytes.byteLength ? "\n… first 4 MiB" : "");
        } catch {
          node.textContent = "Unable to preview this file as UTF-8 text.";
        }
      }

      return Component.noop;
    }),
);

export const mediaPreview = display;

const Events = S.TaggedUnion({ Open: { file: S.instanceOf(File) } });

const pick = Mount.makeStream(
  "ExternalPicker",
  { args: { path: S.String } },
  (input: HTMLInputElement, { path }) =>
    Stream.callback<typeof Events.Type>(
      Effect.fnUntraced(function* (queue) {
        const c = yield* Effect.acquireRelease(
          Effect.sync(() => new AbortController()),
          (a) => Effect.sync(() => a.abort()),
        );

        const desktop = window.factoryCodeDesktop;

        if (path && desktop) {
          const result = yield* Effect.tryPromise(() =>
            desktop.externalFile(path),
          ).pipe(Effect.catch(() => Effect.succeed(null)));

          if (result)
            Queue.offerUnsafe(
              queue,
              Events.cases.Open.make({
                file: new File([new Uint8Array(result.bytes)], result.name),
              }),
            );
        }

        input.addEventListener(
          "change",
          () => {
            const file = input.files?.[0];

            if (file)
              Queue.offerUnsafe(queue, Events.cases.Open.make({ file }));
          },
          { signal: c.signal },
        );
      }),
    ),
);

export const ExternalReader = Html.component({
  name: "ExternalReader",
  props: S.Struct({ path: S.String }),
  model: S.Struct({ file: S.NullOr(S.instanceOf(File)), key: S.Int }),
  message: Events,
}).make({
  init: () => ({ file: null, key: 0 }),
  update: ($, { file }) => ({ file, key: $.model.key + 1 }),
  view: (h, m) => {
    const { file } = m;
    const Reader = file && readerFor(file.name);

    return h.div(
      h.p(
        "Read only. The selected file stays on this device and is never added to the workspace or agent context.",
      ),
      h.props.path && h.code(h.props.path),
      h.input
        .attrs({ type: "file", "aria-label": "Choose external file" })
        .onMount(pick({ path: h.props.path })),
      file &&
        h.div
          .class("local-document")
          .key(String(m.key))
          .children(
            Reader
              ? Reader(h, {
                  key: String(m.key),
                  props: { name: file.name, source: { local: file } },
                })
              : h.pre
                  .class("local-preview scroll")
                  .onMount(display({ source: file })),
          ),
    );
  },
});
