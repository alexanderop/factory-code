import { timeline } from "../activity/state.ts";
import { goalCommand } from "../../../shared/goals.ts";
import { goalReview, goalControl } from "./goals.ts";
import { submitCommand } from "../context/commands.ts";
import {
  canClear,
  compactCommand,
  sessionCommand,
} from "../../../shared/sessions.ts";
import { threadMode } from "../permissions/state.ts";
import { modelOptions } from "../../../shared/models.ts";
import { sideCommand } from "../../../shared/sideChats.ts";
import { canBranch, branchPoint, occupant } from "../../../shared/forks.ts";
import { visibleRuns } from "../shortcuts/shortcuts.ts";
import { targets, effortIssue } from "../models/catalog.ts";
import { accessFields, threadIds } from "../../../shared/context.ts";
import { attachmentFields } from "../../../shared/uploads.ts";
import { uploading } from "../attachments/update.ts";
import { Workspace } from "../../app/definition.ts";
import {
  activeDraft,
  choose,
  fresh,
  draftFields,
  launchFactory,
  selected,
  projectOf,
  usesDirect,
  environmentOf,
  githubAvailable,
} from "../../app/model.ts";
import { setupBrief, designForm } from "../studio/setup.ts";
import { factoryDraft } from "./factoryDraft.ts";
import { Request } from "../../app/ports.ts";
import {
  Action,
  runnerTrusted,
  localFactoryReady,
} from "../../../shared/contracts.ts";

export const threadUpdates = {
  Branch: Workspace.update("Branch", ($, { id, reply }) => {
    const m = $.model;
    const run = m.data.runs.find((a) => a.id === id);

    if (!run || !canBranch(run) || m.busy || !m.online) return m;

    if (reply !== null && run.entries[reply]?.kind !== "result") return m;

    return {
      ...(id === m.thread ? m : choose(m, id)),
      title: reply === null ? "New thread" : run.title.slice(0, 95) + " fork",
      modal: "Start related thread",
      error: "",
      branch: { reply, expected: branchPoint(run, reply) },
    };
  }),
  SearchSidebar: Workspace.update("SearchSidebar", ($, { query, index }) =>
    $.evolve({
      sidebarQuery: query,
      sidebarIndex: index,
      marked: [],
      anchor: "",
    }),
  ),
  Filter: Workspace.update("Filter", ($, { project, filter }) =>
    $.evolve({
      modal: "",
      marked: [],
      anchor: "",
      heading: "",
      sidebarQuery: "",
      sidebarIndex: 0,
      projectFilter: project,
      filter,
    }),
  ),
  Select: Workspace.update("Select", ($, { id, match }) => {
    const next = choose($.model, id);
    const run = selected(next);

    if (!match || !run) return next;
    const find = { open: true, query: match.query, index: 0 };

    const index = timeline(run, next.activity.tools, find).matches.indexOf(
      match.entry,
    );

    return index < 0 ? next : { ...next, activityFind: { ...find, index } };
  }),
  FactoryDraft: Workspace.update("FactoryDraft", ($) => factoryDraft($.model)),
  New: Workspace.update("New", ($, { id, github, group }) => {
    const draft = fresh($.model, id, group);

    return github ? { ...draft, comparisons: [], runner: "github" } : draft;
  }),
  Submit: Workspace.update("Submit", ($, { background }) => {
    const m = $.model,
      p = projectOf(m),
      r = selected(m);

    if (
      (r && occupant(m.data.runs, r, undefined, true)) ||
      (r && m.queuePending[r.id]) ||
      r?.missing ||
      !p ||
      (!m.draft.trim() && !m.attachments.length) ||
      m.busy ||
      uploading(m)
    )
      return m;

    if (
      m.attachments.length &&
      (m.runner === "github" ||
        r?.cloud ||
        (r?.remote && !r.remote.interactive) ||
        r?.provider === "example")
    )
      return $.evolve({
        error: "Choose a local or updated paired runner to send files.",
      });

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
      (!canClear(r) || r?.pendingMerge)
    )
      return $.evolve({
        error:
          "Choose a local or updated paired thread without pending fork context.",
      });

    if (!r && m.runner === "local" && !usesDirect(m) && !localFactoryReady(p))
      return $.evolve({
        error:
          p.factoryProblem ||
          p.factory?.warning ||
          "Choose an allowed factory environment.",
      });

    if (
      !r &&
      m.runner === "local" &&
      !usesDirect(m) &&
      p.factory?.sketchcastRunner &&
      !runnerTrusted(p)
    )
      return $.evolve({
        error: "Enable this project’s local factory runner before sending.",
      });
    const issue = effortIssue(m);

    if (issue) return $.evolve({ error: issue });

    if (sideCommand(r, m.draft) !== undefined)
      return $.evolve({ modal: "New side question", sideSeed: "", error: "" });
    const referenced = threadIds(m.draft).length > 0;

    if (referenced && (m.runner !== "local" || r?.cloud || r?.remote))
      return $.evolve({
        error: "Choose a local run or remove thread references.",
      });

    let afterSend: string | null = null;

    if (background && m.runner === "local") {
      const runs = visibleRuns(m);
      const index = runs.findIndex((run) => run.id === m.thread);
      afterSend = index < 0 ? "" : (runs[index + 1]?.id ?? "");
    }

    if (!r && m.comparisons.length && m.runner === "local") {
      return $.evolve({
        busy: true,
        error: "",
        afterSend,
        sendingDraft: activeDraft(m),
      }).run(
        Request.make({
          draftKey: activeDraft(m),
          action: Action.cases.StartModels.make({
            permission: threadMode(m),
            ...draftFields(m),
            ...attachmentFields(m.attachments),
            ...accessFields(m.draft),
            project: p.id,
            revision: p.revision,
            direct: usesDirect(m),
            ...launchFactory(m),
            prompt: m.draft,
            models: targets(m),
          }),
        }),
      );
    }

    if (
      !r &&
      !p.folder &&
      m.runner === "local" &&
      !m.attachments.length &&
      !referenced
    ) {
      const brief = setupBrief(m.draft);

      if (brief !== undefined) return $.evolve(designForm(m, "project", brief));
    }

    if (!r && m.runner !== "local" && m.runner !== "github") {
      if (!environmentOf(m))
        return $.evolve({ error: "Choose an available environment." });

      return $.evolve({ busy: true, error: "" }).run(
        Request.make({
          action: Action.cases.CheckRunner.make({
            permission: threadMode(m),
            ...draftFields(m),
            environment: m.runner,
            ...attachmentFields(m.attachments),
            project: p.id,
            prompt: m.draft,
            provider: m.provider,
            model: m.model.trim(),
            direct: usesDirect(m),
          }),
        }),
      );
    }

    if (!r && m.runner === "github" && !githubAvailable(p))
      return $.evolve({
        error: "GitHub Actions is unavailable. Choose a new environment.",
      });

    if (!r && m.runner === "github" && p.actionsRepo) {
      return $.evolve({ busy: true, error: "" }).run(
        Request.make({
          action: Action.cases.CheckCloud.make({
            ...draftFields(m),
            project: p.id,
            repo: p.actionsRepo,
            prompt: m.draft,
          }),
        }),
      );
    }

    const compact = compactCommand(m.draft) && !m.attachments.length;

    if (compact && m.modal !== "Compact context")
      return $.evolve({ modal: "Compact context", error: "", afterSend: null });

    if (goalCommand(m.draft)?.kind === "set") {
      if (m.modal !== "Review goal")
        return $.evolve({ modal: "Review goal", error: "", afterSend });
      afterSend = m.afterSend;
    }

    const merge = r?.pendingMerge ? { mergeToken: r.pendingMerge.token } : {};

    const from = r?.remote
      ? { from: r.id, remoteVersion: r.remote.version }
      : r?.workspaceVersion
        ? { from: r.id, workspaceVersion: r.workspaceVersion }
        : { from: r?.id ?? "" };

    return $.evolve({
      busy: true,
      error: "",
      afterSend,
      sendingDraft: activeDraft(m),
    }).run(
      Request.make({
        draftKey: activeDraft(m),
        action: Action.cases.Start.make({
          permission: threadMode(m),
          ...draftFields(m),
          ...attachmentFields(m.attachments),
          ...accessFields(m.draft),
          project: p.id,
          revision: p.revision,
          ...from,
          ...merge,
          direct: usesDirect(m),
          ...launchFactory(m),
          ...modelOptions(m.effort, m.speed),
          provider: m.provider,
          model: m.model.trim(),
          prompt: m.draft,
        }),
      }),
    );
  }),
};
