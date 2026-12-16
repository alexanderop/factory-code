import {
  canClear,
  sessionCommand,
  compactCommand,
} from "../../../shared/sessions.ts";
import { stepPrompt } from "../composer/history.ts";
import { afterSteer, steerDraft } from "./steering.ts";
import { modelOptions } from "../../../shared/models.ts";
import { effortIssue } from "../models/catalog.ts";
import { sideCommand } from "../../../shared/sideChats.ts";
import { accessFields } from "../../../shared/context.ts";
import {
  attachmentFields,
  attachmentProblem,
} from "../../../shared/uploads.ts";
import { uploading } from "../attachments/update.ts";
import {
  Action,
  QueueChange,
  emptyQueue,
  promptLimit,
} from "../../../shared/contracts.ts";
import { Workspace } from "../../app/definition.ts";
import { goalReview, goalControl } from "./goals.ts";
import { submitCommand } from "../context/commands.ts";
import { selected, type Model } from "../../app/model.ts";
import { linkFragment, openLink, draftFromLink } from "./links.ts";
import {
  CopyLink,
  Request,
  TurnRequest,
  SteerRequest,
  SaveStash,
} from "../../app/ports.ts";

function appendToDraft(
  m: Model,
  text: string,
  files: Model["attachments"],
): Model {
  const draft = [m.draft, text].filter(Boolean).join("\n\n");
  const existing = new Set(m.attachments.map((file) => file.id));

  const attachments = [
    ...m.attachments,
    ...files.filter((file) => !existing.has(file.id)),
  ];

  const error = attachmentProblem(attachments);

  if (error) return { ...m, error };

  if (draft.length > promptLimit)
    return {
      ...m,
      error:
        "These prompts exceed the message limit together. Shorten the text or copy it separately.",
    };

  return {
    ...m,
    draft,
    attachments,
    recall: -1,
    modal: "",
    query: "",
    error: "",
  };
}

export const composerUpdates = {
  QuoteSelection: Workspace.update("QuoteSelection", ($, { index, text }) =>
    $.evolve({ selection: text ? { index, text } : null }),
  ),
  Cite: Workspace.update("Cite", ($, { index }) => {
    const m = $.model;
    const run = selected(m);
    const reply = run?.entries[index];

    if (!run || reply?.kind !== "result") return m;

    const number = run.entries
      .slice(0, index + 1)
      .filter((e) => e.kind === "result").length;

    return $.evolve({
      modal: "Cite reply",
      comment: "",
      error: "",
      reviewLocation:
        "[Reply " + number + "](#reply-" + run.id + "-" + index + ")",
      reviewSource:
        m.selection?.index === index ? m.selection.text : reply.text,
    });
  }),
  CopyLink: Workspace.update("CopyLink", ($, message) => {
    try {
      const fragment = linkFragment($.model, message);

      return $.run(CopyLink.make({ fragment }));
    } catch (error) {
      return $.evolve({
        error:
          error instanceof Error ? error.message : "Unable to create a link.",
      });
    }
  }),
  LinkReady: Workspace.update("LinkReady", ($, { url, copied }) =>
    $.evolve({ linkText: url, copied, modal: "Share link", error: "" }),
  ),
  ReceiveLink: Workspace.update("ReceiveLink", ($, { link }) =>
    $.model.loaded ? openLink($.model, link) : $.evolve({ incoming: link }),
  ),
  OpenLinkedDraft: Workspace.update("OpenLinkedDraft", ($, { thread }) =>
    $.model.incoming ? draftFromLink($.model, thread) : $.model,
  ),
  Steered: Workspace.update("Steered", ($, { action, error }) =>
    afterSteer($.model, action, error),
  ),
  Enqueue: Workspace.update("Enqueue", ($, { mode }) => {
    const m = $.model;
    const run = selected(m);

    if (
      !run ||
      m.queuePending[run.id] ||
      m.steeringPending[run.id] ||
      m.data.steering?.[run.id]?.busy ||
      (!m.draft.trim() && !m.attachments.length) ||
      uploading(m) ||
      m.busy ||
      !m.online
    )
      return m;

    const reviewGoal = goalReview(m);

    if (reviewGoal) return $.evolve(reviewGoal);
    const control = goalControl(m);

    if (control)
      return $.evolve({ busy: true, error: "" }).run(
        Request.make({ action: control }),
      );
    const command = submitCommand(m);

    if (command) return command;

    if (
      sessionCommand(m.draft) &&
      !m.attachments.length &&
      (!canClear(run) || run.pendingMerge)
    )
      return $.evolve({
        error:
          "Choose a local or updated paired thread without pending fork context.",
      });

    if (
      !m.attachments.length &&
      compactCommand(m.draft) &&
      m.modal !== "Compact context"
    )
      return $.evolve({ modal: "Compact context", error: "" });
    const issue = effortIssue(m);

    if (issue) return $.evolve({ error: issue });

    if (sideCommand(run, m.draft) !== undefined)
      return $.evolve({ modal: "New side question", sideSeed: "", error: "" });
    const access = accessFields(m.draft);

    if (run.remote && access.threadAccess)
      return $.evolve({
        error: "Remove local thread references before sending to a runner.",
      });

    if (
      access.threadAccess &&
      m.modal !== "Queue with thread access" &&
      m.modal !== "Change goal"
    )
      return $.evolve({ modal: "Queue with thread access", error: "" });

    const preferred = m.activity.follow === "Steer";

    const steer =
      mode === "Steer" ||
      (!mode && preferred) ||
      (mode === "opposite" && !preferred);

    const immediate = steerDraft(m, run);

    if (steer && immediate)
      return $.evolve({
        steeringPending: { ...m.steeringPending, [run.id]: true },
        error: "",
      }).run(SteerRequest.make({ action: immediate }));

    if (mode === "Steer" && !immediate)
      return $.evolve({
        error:
          "The current turn cannot accept this message. Queue a follow-up instead.",
      });

    const action = Action.cases.Queue.make({
      id: run.id,
      revision: (run.queue ?? emptyQueue).revision,
      change: QueueChange.cases.Add.make({
        prompt: m.draft,
        ...attachmentFields(m.attachments),
        ...access,
        provider: m.provider,
        model: m.model.trim(),
        ...modelOptions(m.effort, m.speed),
      }),
    });

    return $.evolve({
      queuePending: { ...m.queuePending, [run.id]: true },
      error: "",
    }).run(TurnRequest.make({ action }));
  }),
  EditQueued: Workspace.update("EditQueued", ($, { item }) => {
    if ($.model.busy) return $.model;
    const queue = selected($.model)?.queue;

    if (!queue) return $.model;

    const turn = item
      ? queue.items.find((i) => i.id === item)
      : queue.items.at(-1);

    if (!turn || turn.resumeToken) return $.model;

    return $.evolve({
      modal: "Edit queued message",
      queueItem: turn.id,
      queueText: turn.prompt,
      queueAttachments: turn.attachments ?? [],
      queueRevision: queue.revision,
      error: "",
    });
  }),
  RecoverQueued: Workspace.update("RecoverQueued", ($) => {
    const m = $.model;

    if (
      m.modal !== "Edit queued message" ||
      m.busy ||
      uploading(m, true) ||
      selected(m)?.queue?.revision === m.queueRevision
    )
      return m;
    const next = appendToDraft(m, m.queueText, m.queueAttachments);

    return next.error
      ? next
      : {
          ...next,
          queueText: "",
          queueAttachments: [],
          queueItem: "",
          followUp: selected(m)?.status === "waiting" || m.followUp,
        };
  }),
  Recall: Workspace.update("Recall", ($, { older }) => {
    const m = $.model;

    const run = selected(m);

    if (
      !run ||
      uploading(m) ||
      ((m.draft || m.attachments.length) && m.recall < 0)
    )
      return m;

    const recall = stepPrompt(run, m.recall, older);

    if (recall === m.recall) return m;
    const prompt = run.entries[recall];

    return $.evolve({
      draft: prompt?.text ?? "",
      attachments: prompt?.attachments ?? [],
      recall,
    });
  }),
  PrepareSession: Workspace.update("PrepareSession", ($, { command }) => {
    const m = $.model;

    if (
      m.busy ||
      m.draft ||
      m.attachments.length ||
      uploading(m) ||
      !canClear(selected(m))
    )
      return m;

    return $.evolve({
      draft: command,
      modal: command === "/compact" ? "Compact context" : "",
      recall: -1,
      error: "",
      afterSend: null,
      followUp: true,
    });
  }),
  RecoverPrompt: Workspace.update("RecoverPrompt", ($) => {
    const m = $.model;
    const draft = selected(m)?.rewindDraft;

    if (!draft || m.busy || m.draft || m.attachments.length || uploading(m))
      return m;

    return $.evolve({
      draft: draft.prompt,
      attachments: draft.attachments,
      recall: -1,
      draftEpoch: m.draftEpoch + 1,
    });
  }),
  StashPrompt: Workspace.update("StashPrompt", ($) => {
    const { thread, project, draft, stash, busy, attachments } = $.model;

    if (busy || uploading($.model)) return $.model;

    if (!draft.trim() && !attachments.length) {
      if (stash.length === 1)
        return $.evolve({
          draft: stash[0].text,
          attachments: stash[0].attachments ?? [],
          recall: -1,
          modal: "",
          error: "",
        });

      return $.evolve({
        modal: "Prompt stash",
        pickerIndex: -1,
        query: "",
        error: "",
      });
    }

    return $.evolve({ busy: true, error: "" }).run(
      SaveStash.make({ thread, project, text: draft, remove: "", attachments }),
    );
  }),
  DeleteStash: Workspace.update("DeleteStash", ($, { id }) => {
    const { thread, project, busy } = $.model;

    if (busy) return $.model;

    return $.evolve({ busy: true, error: "" }).run(
      SaveStash.make({
        thread,
        project,
        text: "",
        remove: id,
        attachments: [],
      }),
    );
  }),
  StashSaved: Workspace.update(
    "StashSaved",
    ($, { stash, thread, project, text, attachments }) => {
      const m = $.model;

      if (
        (!text && !attachments.length) ||
        attachments.length !== m.attachments.length ||
        attachments.some((f, i) => f.id !== m.attachments[i]?.id) ||
        m.thread !== thread ||
        m.project !== project ||
        text !== m.draft
      )
        return $.evolve({ busy: false, stash });

      return $.evolve({
        busy: false,
        stash,
        recall: -1,
        draft: "",
        attachments: [],
        modal: m.modal === "Edit from here" ? m.modal : "",
        error: "",
      });
    },
  ),
  StashChanged: Workspace.update("StashChanged", ($, { stash }) =>
    $.evolve({ stash }),
  ),
  RestorePrompt: Workspace.update("RestorePrompt", ($, { id }) => {
    const m = $.model;
    const item = m.stash.find((s) => s.id === id);

    return item && !m.busy
      ? appendToDraft(m, item.text, item.attachments ?? [])
      : m;
  }),
};
