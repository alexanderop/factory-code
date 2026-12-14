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
import { Button, Icon, inputStyle } from "../../components/controls.ts";
import { active, type H, focus } from "../../app/ui.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";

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
  const query = m.fileFilter.toLowerCase();
  const folders = new Set<string>();
  const matches: string[] = [];

  const unsaved = docs
    .filter((d) => d.text !== d.draft && !m.paths.includes(d.path))
    .map((d) => d.path);

  for (const path of [...unsaved, ...m.paths]) {
    if (query) {
      if (path.toLowerCase().includes(query)) matches.push(path);
    } else if (path.startsWith(m.folder)) {
      const separator = path.indexOf("/", m.folder.length);

      if (separator === -1) matches.push(path);
      else folders.add(path.slice(0, separator + 1));
    }
  }

  const parent = m.folder.slice(
    0,
    m.folder.lastIndexOf("/", m.folder.length - 2) + 1,
  );

  const pending = m.busy || !m.online;
  const locked = active(r) || r.archived || !!occupant(m.data.runs, r);
  const dirty = doc && doc.text !== doc.draft;

  const Reader = readerFor(m.openPath);
  const media = documentKind(m.openPath) === "media";

  const heading = [
    Button(h, {
      label: m.fileIndex ? "Hide file list" : "Show file list",
      variant: "icon",
      icon: "PanelLeft",
      onClick: Msg.Toggle({ key: "fileIndex" }),
    }),
    h.code
      .class("tw:mr-auto truncate")
      .attr("title", m.openPath)
      .children(m.openPath),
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
      h.div.class("file-index").children(
        h.div.class("line").children(
          h.input
            .class(inputStyle)
            .attrs({ "aria-label": "Find file", placeholder: "Find file…" })
            .onMount(focus({}))
            .value(m.fileFilter)
            .on("input", (e) => set("fileFilter", e.value)),
          Button(h, {
            label: "Refresh files",
            icon: "RefreshCw",
            variant: "icon",
            onClick: list(id),
            disabled: pending || m.listing === id,
          }),
        ),
        h.div.class("line").children(
          Button(h, {
            label: "Create file",
            icon: "Plus",
            variant: "plain",
            disabled: pending || locked,
            onClick: set("modal", "Create file"),
          }),
          Button(h, {
            label: "Open external file",
            icon: "Folder",
            variant: "icon",
            onClick: set("modal", "External file"),
          }),
        ),
        h.div.class("scroll").children(
          !query &&
            m.folder &&
            h.button
              .class("file-path")
              .attr("aria-label", "Parent directory")
              .on("click", set("folder", parent))
              .children(
                Icon(h, "ArrowUp", 14),
                h.strong.class("truncate").children(m.folder),
              ),
          Array.from(folders, (folder) =>
            h.button
              .key(folder)
              .class("file-path")
              .attr("aria-label", "Browse " + folder)
              .on("click", set("folder", folder))
              .children(
                Icon(h, "Folder", 14),
                h.span
                  .class("truncate")
                  .children(folder.slice(m.folder.length, -1)),
              ),
          ),
          matches.slice(0, 200).map((path) => {
            const draft = docs.find((d) => d.path === path);
            const modified = draft && draft.text !== draft.draft;

            return h.button
              .key(path)
              .class("file-path", m.openPath === path && "highlight")
              .attrs({ "aria-label": "Open " + path, title: path })
              .disabled(pending)
              .on("click", modified ? set("openPath", path) : read(path))
              .children(
                Icon(h, modified ? "Pencil" : "FileCode2", 14),
                h.span
                  .class("truncate")
                  .children(query ? path : path.slice(m.folder.length)),
              );
          }),
          matches.length > 200 &&
            h.small(
              "Showing 200 of " + matches.length + ". Refine your search.",
            ),
          !matches.length &&
            !folders.size &&
            !m.busy &&
            h.small(m.listing === id ? "Loading files…" : "No matching files"),
        ),
      ),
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
                      pending || locked || !dirty || unsaved.includes(doc.path),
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
                      locked: locked || pending,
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
