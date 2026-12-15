import { Task } from "../../../shared/tasks.ts";
import { blankDraft } from "../drafts/sessions.ts";
import { Workspace } from "../../app/definition.ts";
import { projectOf, fresh } from "../../app/model.ts";
import { DismissTask, SaveTerminal } from "../../app/ports.ts";
import { arrange, layoutOf } from "../terminal/layout.ts";
import { savedLayout } from "../terminal/update.ts";
import {
  availability,
  panelOf,
  openSurface,
  changePanel,
  closeTab,
  reorder,
} from "./state.ts";

export const panelUpdates = {
  OpenTask: Workspace.update("OpenTask", ($, { id }) => {
    const m = $.model;
    const task = m.data.tasks?.find((t) => t.id === id);

    if (!task || !m.data.projects.some((p) => p.id === task.project)) return m;

    const same =
      projectOf(m)?.id === task.project &&
      (Task.guards.Evaluation(task) || availability(m).Design);

    const base = same ? m : fresh(m, task.project);

    const next = {
      ...base,
      taskNotice: "",
      taskTarget: id,
      taskVisit: m.taskVisit + 1,
    };

    return Task.guards.Design(task)
      ? openSurface(next, "Design")
      : { ...next, modal: "Evaluations" };
  }),
  DismissTask: Workspace.update("DismissTask", ($, { id }) =>
    $.evolve({}).run(DismissTask.make({ id })),
  ),
  TaskDismissed: Workspace.update("TaskDismissed", ($, { error }) =>
    error ? $.evolve({ error }) : $.model,
  ),
  ImplementDesign: Workspace.update(
    "ImplementDesign",
    ($, { project, text }) => {
      const draft = blankDraft($.model, project);

      const provider = ["codex", "claude-code"].includes(draft.provider)
        ? draft.provider
        : draft.data.providers.includes("codex")
          ? "codex"
          : "claude-code";

      const next = {
        ...draft,
        workflow: "direct",
        provider,
        comparisons: [],
        model: provider === draft.provider ? draft.model : "",
        effort: provider === draft.provider ? draft.effort : "",
        speed: provider === draft.provider ? draft.speed : "",
        draft: text,
        draftEpoch: draft.draftEpoch + 1,
        recall: -1,
      };

      return changePanel(next, {
        ...panelOf(next),
        open: false,
        maximized: false,
      });
    },
  ),
  AwsRevoked: Workspace.update("AwsRevoked", ($) =>
    $.evolve({ awsEpoch: $.model.awsEpoch + 1 }),
  ),
  AwsQuote: Workspace.update("AwsQuote", ($, { id, text, inline }) => {
    const m = $.model;

    if (m.thread !== id) return m;

    const next = {
      ...m,
      draft: [m.draft, text].filter(Boolean).join("\n\n"),
      draftEpoch: m.draftEpoch + 1,
      recall: -1,
    };

    return inline
      ? next
      : changePanel(next, { ...panelOf(m), open: !m.narrow, maximized: false });
  }),
  Details: Workspace.update("Details", ($, { open }) =>
    $.evolve({ detailsOpen: open }),
  ),
  OpenSurface: Workspace.update("OpenSurface", ($, { tab, add }) => {
    const m = $.model;
    const next = openSurface(m.taskTarget ? { ...m, taskTarget: "" } : m, tab);

    if (!add || next === m || !panelOf(m).tabs.includes(tab)) return next;

    if (
      tab === "Browser" &&
      !m.preview.recording &&
      (!m.preview.info.agent || m.preview.info.taken)
    )
      return {
        ...next,
        preview: {
          ...next.preview,
          creating: true,
          address: "",
          drawer: "",
          picking: false,
        },
      };

    if (tab === "Terminal") {
      const layout = arrange(layoutOf(m), "New");

      return $.evolve({
        ...next,
        terminals: { ...m.terminals, [m.thread]: layout },
        shellFocus: m.shellFocus + 1,
      }).run(
        SaveTerminal.make({ id: m.thread, layout: savedLayout(next, layout) }),
      );
    }

    return next;
  }),
  CloseSurface: Workspace.update("CloseSurface", ($, { tab }) =>
    changePanel($.model, closeTab(panelOf($.model), tab)),
  ),
  MoveSurface: Workspace.update("MoveSurface", ($, { tab, to }) =>
    changePanel($.model, reorder(panelOf($.model), tab, to)),
  ),
  MaximizePanel: Workspace.update("MaximizePanel", ($) => {
    const panel = panelOf($.model);

    const m = $.model;

    const maximized =
      panel.maximized || (panel.active === "Browser" && m.preview.large);

    return changePanel(
      { ...m, preview: { ...m.preview, large: false } },
      { ...panel, maximized: !maximized },
    );
  }),
  PanelWidth: Workspace.update("PanelWidth", ($, { width }) =>
    changePanel($.model, {
      ...panelOf($.model),
      width: Math.min(10000, Math.max(0, width)),
    }),
  ),
};
