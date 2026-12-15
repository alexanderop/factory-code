import { Predicate } from "effect";
import { openSets, blankAnswer, keyFor } from "../questions/state.ts";
import { attachmentProblem } from "../../../shared/uploads.ts";
import { Workspace } from "../../app/definition.ts";
import { choose, selected, activeDraft, type Model } from "../../app/model.ts";
import { initialViewer } from "../viewer/state.ts";
import { ReadUpload } from "../../app/ports.ts";

export function owner(m: Model, queue: boolean | string = false) {
  if (Predicate.isString(queue)) return queue;

  return queue ? "queue/" + m.queueItem : activeDraft(m);
}

export function uploading(m: Model, queue = false) {
  return m.uploads.some((u) => u.owner === owner(m, queue));
}

export const attachmentUpdates = {
  InsertPrompt: Workspace.update(
    "InsertPrompt",
    ($, { owner: key, text, replace }) => {
      if (key && key !== owner($.model)) return $.model;

      const draft = replace
        ? text
        : [$.model.draft, text].filter(Boolean).join("\n");

      return $.evolve({ draft, modal: "", recall: -1 });
    },
  ),
  UndoAttachment: Workspace.update("UndoAttachment", ($) => {
    const { removedFile, attachments } = $.model;

    if (!removedFile || removedFile.owner !== owner($.model)) return $.model;
    const files = [...attachments];
    files.splice(removedFile.index, 0, removedFile.file);
    const error = attachmentProblem(files);

    return error
      ? $.evolve({ error })
      : $.evolve({ attachments: files, removedFile: null, error: "" });
  }),
  DropOnThread: Workspace.update("DropOnThread", ($, { id }) => {
    const m = $.model;
    const run = m.data.runs.find((r) => r.id === id);

    if (
      !run ||
      run.archived ||
      (run.remote && (!run.remote.interactive || !run.remote.version)) ||
      run.cloud ||
      run.provider === "example"
    )
      return m;

    return { ...choose(m, id), followUp: run.status === "waiting" };
  }),
  UploadFolder: Workspace.update(
    "UploadFolder",
    ($, { owner: key, path, error }) => {
      if (error) return $.evolve({ error });

      if (!path) return $.model;
      const m = $.model;

      if (
        key.startsWith("question/") ||
        m.runner !== "local" ||
        selected(m)?.remote
      )
        return $.evolve({
          error: "Folder mentions are available in local messages only.",
        });
      const mention = "@" + JSON.stringify(path) + " ";
      const append = (s: string) => [s, mention].filter(Boolean).join(" ");

      if (key === owner(m))
        return $.evolve({ draft: append(m.draft), recall: -1 });

      if (key.startsWith("queue/"))
        return key === owner(m, true)
          ? $.evolve({ queueText: append(m.queueText) })
          : m;
      const draft = m.drafts[key] ?? { text: "", note: "", commit: "" };

      return $.evolve({
        drafts: { ...m.drafts, [key]: { ...draft, text: append(draft.text) } },
      });
    },
  ),
  UploadProgress: Workspace.update(
    "UploadProgress",
    ($, { owner, token, name, percent }) => {
      const uploads = $.model.uploads;

      const next = {
        owner: uploads.find((u) => u.token === token)?.owner ?? owner,
        token,
        name,
        percent,
      };

      return $.evolve({
        uploads: uploads.some((u) => u.token === token)
          ? uploads.map((u) => (u.token === token ? next : u))
          : [...uploads, next],
      });
    },
  ),
  UploadDone: Workspace.update("UploadDone", ($, { token, file, error }) => {
    const m = $.model;
    const upload = m.uploads.find((u) => u.token === token);

    if (!upload) return m;
    const uploads = m.uploads.filter((u) => u.token !== token);

    if (!file) return $.evolve({ uploads, error: error || m.error });
    const key = upload.owner;

    if (key.startsWith("question/")) {
      const set = openSets(m.data).find((s) =>
        s.items.some((item, i) => item.custom && keyFor(s, i) === key),
      );

      if (!set) return $.evolve({ uploads });
      const draft = m.questionDrafts[key] ?? blankAnswer;

      const error = attachmentProblem([
        ...set.items.flatMap(
          (_, i) => m.questionDrafts[keyFor(set, i)]?.attachments ?? [],
        ),
        file,
      ]);

      if (error) return $.evolve({ uploads, error });

      return $.evolve({
        uploads,
        questionDrafts: {
          ...m.questionDrafts,
          [key]: { ...draft, attachments: [...draft.attachments, file] },
        },
      });
    }

    const queue = key.startsWith("queue/");

    if (
      queue &&
      (key !== owner(m, true) ||
        !["Edit queued message", "Queue attachment"].includes(m.modal))
    )
      return $.evolve({ uploads });
    const active = key === owner(m);
    const draft = m.drafts[key] ?? { text: "", note: "", commit: "" };

    const attachments = [
      ...(queue
        ? m.queueAttachments
        : active
          ? m.attachments
          : (draft.attachments ?? [])),
      file,
    ];

    const problem = attachmentProblem(attachments);

    if (problem) return $.evolve({ uploads, error: problem });

    if (queue) return $.evolve({ uploads, queueAttachments: attachments });

    if (active) return $.evolve({ uploads, attachments, recall: -1 });

    return $.evolve({
      uploads,
      drafts: { ...m.drafts, [key]: { ...draft, attachments } },
    });
  }),
  Detach: Workspace.update("Detach", ($, { id, queue }) => {
    if (Predicate.isString(queue)) {
      const drafts = $.model.questionDrafts;
      const answer = drafts[queue];

      if (!answer) return $.model;

      return $.evolve({
        questionDrafts: {
          ...drafts,
          [queue]: {
            ...answer,
            attachments: answer.attachments.filter((f) => f.id !== id),
          },
        },
      });
    }

    const key = queue ? "queueAttachments" : "attachments";

    return $.evolve({
      ...(!queue && $.model.attachments.some((f) => f.id === id)
        ? {
            removedFile: {
              owner: owner($.model),
              file: $.model.attachments.find((f) => f.id === id)!,
              index: $.model.attachments.findIndex((f) => f.id === id),
            },
          }
        : undefined),
      [key]: $.model[key].filter((f) => f.id !== id),
      recall: -1,
      error: "",
    });
  }),
  ViewAttachment: Workspace.update("ViewAttachment", ($, { file, images }) => {
    const next = $.evolve({
      modal:
        $.model.modal === "Edit queued message"
          ? "Queue attachment"
          : "Attachment",
      viewing: { file, images },
      fileContent: null,
      attachmentViewer: initialViewer(),
      error: "",
    });

    return file.type === "text/plain"
      ? next.run(ReadUpload.make({ id: file.id, size: file.size }))
      : next;
  }),
  FileContent: Workspace.update("FileContent", ($, { id, text }) =>
    $.model.viewing?.file.id === id
      ? $.evolve({
          fileContent: text,
          error: text === null ? "File unavailable. It may have expired." : "",
        })
      : $.model,
  ),
};
