import { fileIndex } from "./indexView.ts";
import { folderOf } from "./listing.ts";
import { mediaPreview } from "./preview.ts";
import { readerFor } from "../viewer/readers.ts";
import { documentKind } from "../../../shared/documents.ts";
import { previewDocument } from "../viewer/view.ts";
import { format, FileLocation, fileScope } from "../viewer/state.ts";
import { occupant } from "../../../shared/forks.ts";
import { Mount } from "@effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { FileRequest } from "../../../shared/files.ts";
import { Action, type Run } from "../../../shared/contracts.ts";
import { Button, Icon } from "../../components/controls.ts";
import { active, type H } from "../../app/ui.ts";
import { checkoutKey, Msg, send, set, type Model } from "../../app/model.ts";

const request = (id: string, request: FileRequest) =>
  send(Action.cases.Files.make({ id, request }));

const list = (id: string) => request(id, FileRequest.cases.List.make({}));

const load = Mount.makeStream(
  "ListFiles",
  { args: { id: Schema.String } },
  (_node: HTMLElement, { id }) => Stream.make(list(id)),
);

const args = Schema.Struct({
  id: Schema.String,
  revision: Schema.String,
  original: Schema.String,
  path: Schema.String,
  text: Schema.String,
  locked: Schema.Boolean,
  location: Schema.NullOr(FileLocation),
});

const mount = Mount.makeStream(
  "FileEditor",
  { args },
  (
    node: HTMLElement,
    { id, revision, original, path, text, locked, location },
    changes,
  ) =>
    Stream.callback<Msg>(
      Effect.fnUntraced(function* (queue) {
        const { editor, reveal, setLocked } = yield* Effect.promise(
          () => import("./editor.ts"),
        );

        const view = yield* Effect.acquireRelease(
          Effect.sync(() =>
            editor(
              node,
              path,
              text,
              locked,
              (text) => Queue.offerUnsafe(queue, Msg.EditFile({ path, text })),
              (text) => {
                if (text !== original)
                  Queue.offerUnsafe(
                    queue,
                    request(
                      id,
                      FileRequest.cases.Save.make({ path, text, revision }),
                    ),
                  );
              },
              (range) =>
                Queue.offerUnsafe(
                  queue,
                  Msg.ReviewSelection({
                    selection: range ? { kind: "file", path, ...range } : null,
                  }),
                ),
            ),
          ),
          (view) => Effect.sync(() => view.destroy()),
        );

        let applied = false;

        function jump(target: FileLocation | null) {
          if (!target) {
            applied = false;

            return;
          }

          if (applied) return;
          applied = true;
          reveal(view, target);
          Queue.offerUnsafe(queue, Msg.JumpDone({ path }));
        }

        jump(location);
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            setLocked(view, next.locked);
            jump(next.location);
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

export function fileBrowser(h: H, m: Model, r: Run, panel = false) {
  const { id } = r;
  const docs = m.documents.filter((d) => d.id === id);
  const doc = docs.find((d) => d.path === m.openPath);

  const scope = doc ? fileScope(id, doc.path) : "";

  const preview = !!scope && m.filePreview === scope;

  const edited = new Set(
    docs.flatMap((d) => (d.text === d.draft ? [] : [d.path])),
  );

  const unsaved = [...edited].filter((path) => !m.paths.includes(path));

  const pending = m.busy || !m.online;
  const locked = active(r) || r.archived || !!occupant(m.data.runs, r);
  const dirty = edited.has(m.openPath);
  const moved = !!doc?.checkout && doc.checkout !== checkoutKey(r);

  const Reader = readerFor(m.openPath);
  const media = documentKind(m.openPath) === "media";

  const copyKey = "file-path/" + id + "/" + m.openPath;
  const copied = m.copiedText === copyKey;

  const heading = [
    Button(h, {
      label: m.fileIndex ? "Hide file list" : "Show file list",
      variant: "icon",
      icon: "PanelLeft",
      onClick: Msg.Toggle({ key: "fileIndex" }),
    }),
    h.button
      .class("file-reveal truncate")
      .attrs({
        type: "button",
        title: m.openPath + " · Reveal in file list",
        "aria-label": "Reveal " + m.openPath + " in file list",
      })
      .on("click", set("folder", folderOf(m.openPath)))
      .children(m.openPath),
    Button(h, {
      label: copied ? "Path copied" : "Copy relative path",
      icon: copied ? "Check" : "Copy",
      variant: "icon",
      onClick: Msg.CopyText({ key: copyKey, text: m.openPath }),
    }),
    dirty && h.small("Unsaved"),
    Button(h, {
      label: "Move file",
      icon: "Pencil",
      variant: "icon",
      disabled: pending || locked || !!dirty,
      onClick: set("modal", "Move file"),
    }),
    !panel &&
      !m.compact &&
      !m.preview.open &&
      Button(h, {
        label: m.fileSplit
          ? "Hide chat beside files"
          : "Show chat beside files",
        variant: "icon",
        icon: "PanelRight",
        selected: m.fileSplit,
        onClick: Msg.Toggle({ key: "fileSplit" }),
      }),
  ];

  const mention =
    !active(r) &&
    r.provider !== "example" &&
    Button(h, {
      label: "Mention in chat",
      icon: "MessageSquare",
      variant: "icon",
      onClick: Msg.Mention({ path: m.openPath }),
    });

  function read(path: string) {
    if (documentKind(path)) return Msg.OpenWorkingFile({ path });

    return request(id, FileRequest.cases.Read.make({ path }));
  }

  return h.div
    .class(
      "file-browser",
      (doc || Reader || media) && !m.fileIndex && "file-only",
    )
    .key(id)
    .onMount(load({ id }))
    .children(
      fileIndex(h, m, {
        id,
        panel,
        unsaved,
        edited,
        locked,
        refresh: list(id),
        read,
      }),
      media
        ? h.div.class("file-view").children(
            h.div.class("line").children(...heading, mention),
            h.div
              .key(m.openPath)
              .class("local-preview scroll")
              .onMount(
                mediaPreview({
                  source: {
                    id,
                    path: m.openPath,
                    version: r.workspaceVersion ?? "",
                  },
                }),
              ),
          )
        : Reader
          ? h.div.class("file-view").children(
              h.div.class("line").children(...heading, mention),
              Reader(h, {
                key: JSON.stringify([id, m.openPath, r.workspaceVersion]),
                props: {
                  name: m.openPath,
                  source: {
                    id,
                    path: m.openPath,
                    version: r.workspaceVersion ?? "",
                  },
                },
              }),
            )
          : doc
            ? h.div.class("file-view").children(
                h.div.class("line").children(
                  ...heading,
                  Button(h, {
                    label: preview
                      ? "Edit source"
                      : "Preview " + format(doc.path),
                    variant: "plain",
                    icon: preview ? "CodeXml" : "Eye",
                    onClick: Msg.FilePreview({ scope: preview ? "" : scope }),
                  }),
                  !locked &&
                    r.provider !== "example" &&
                    m.reviewSelection?.kind === "file" &&
                    m.reviewSelection.path === doc.path &&
                    Button(h, {
                      label: "Comment on selection",
                      icon: "MessageSquare",
                      onClick: Msg.ReviewLine({
                        location: m.reviewSelection.location,
                        source: m.reviewSelection.source,
                      }),
                    }),
                  mention,
                  Button(h, {
                    label: "Compare with disk",
                    icon: "FileDiff",
                    variant: "icon",
                    disabled: pending || !dirty || unsaved.includes(doc.path),
                    onClick: Msg.CompareFile({ path: doc.path }),
                  }),
                  Button(h, {
                    label: dirty ? "Discard edits" : "Reload file",
                    variant: "plain",
                    onClick:
                      unsaved.includes(doc.path) && m.listing !== id
                        ? Msg.DiscardFile({
                            id,
                            path: doc.path,
                            revision: doc.revision,
                          })
                        : read(doc.path),
                    disabled: pending,
                  }),
                  Button(h, {
                    label: "Save file",
                    className: preview && !dirty ? "viewer-save" : "",
                    variant: "primary",
                    disabled:
                      pending ||
                      moved ||
                      locked ||
                      !dirty ||
                      unsaved.includes(doc.path),
                    onClick: request(
                      id,
                      FileRequest.cases.Save.make({
                        path: doc.path,
                        text: doc.draft,
                        revision: doc.revision,
                      }),
                    ),
                  }),
                ),
                moved &&
                  h.small(
                    "This draft belongs to another checkout. Copy your edits before discarding it.",
                  ),
                dirty &&
                  doc.disk &&
                  h.details
                    .class("disk-comparison")
                    .attr("open", "")
                    .children(
                      h.summary(
                        doc.disk.revision === doc.revision
                          ? "On disk · original version"
                          : "Changed on disk · your edits are preserved below",
                      ),
                      h.pre(doc.disk.text),
                    ),
                locked &&
                  h.small("Read only while the run is active or archived."),
                h.div
                  .class("file-editor", preview && "md-hidden")
                  .key([id, doc.path, doc.revision, m.fileReload].join(":"))
                  .onMount(
                    mount({
                      id,
                      revision: doc.revision,
                      original: doc.text,
                      path: doc.path,
                      text: doc.draft,
                      locked: moved || locked || pending,
                      location:
                        !pending && !preview && m.fileJump?.path === doc.path
                          ? m.fileJump.location
                          : null,
                    }),
                  ),
                preview &&
                  previewDocument(h, m, doc.draft, doc.path, scope, r.cwd),
              )
            : h.div
                .class("file-welcome")
                .children(
                  Icon(h, "Files", 25),
                  h.p("Choose a workspace file"),
                  h.small(
                    r.folder
                      ? "Local files · UTF-8 up to 4 MiB · media, PDF, SQLite or archive up to 64 MiB"
                      : "Tracked and unignored files · UTF-8 up to 4 MiB · media, PDF, SQLite or archive up to 64 MiB",
                  ),
                ),
    );
}
