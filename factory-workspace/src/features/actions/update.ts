import { openSurface } from "../workspacePanel/state.ts";
import {
  emptyScripts,
  issue,
  ProjectReply,
  ProjectRequest,
} from "../../../shared/projectActions.ts";
import { BrowserAction } from "../../../shared/browser.ts";
import type { Slot, RunningShells } from "../../../shared/terminal.ts";
import { Workspace } from "../../app/definition.ts";
import { PreviewRequest, SubmitAction } from "../../app/ports.ts";
import { selected, type Model } from "../../app/model.ts";
import { layoutOf, selectSlot, idle } from "../terminal/layout.ts";
import { emptyEditor, mergeScripts, available } from "./state.ts";

export function actionPreview(m: Model, url: string) {
  return {
    model: {
      ...openSurface(m, "Browser"),
      shellLarge: false,
      preview: { ...m.preview, open: true, loading: true, error: "" },
    },
    request: PreviewRequest.make({
      id: m.thread,
      action: BrowserAction.cases.Open.make({ url }),
    }),
  };
}

// A background job can arrive before the start response or after blocking setup completes.
export function setupPreview(m: Model, previous: RunningShells = []) {
  if (!m.thread || m.preview.open || m.modal) return;

  const job = m.runningShells.find(
    (s) =>
      s.id === m.thread &&
      s.action?.trigger === "setup" &&
      s.action.exit === null &&
      s.action.autoOpenPreview &&
      !previous.some((old) => old.id === s.id && old.slot === s.slot),
  )?.action;

  if (job?.previewUrl) return actionPreview(m, job.previewUrl);
}

function openShell(m: Model, slot: Slot) {
  const prev = m.panes[slot] ?? idle;
  const layout = selectSlot(layoutOf(m), slot);

  return {
    ...m,
    modal: "",
    query: "",
    shell: true,
    shellLarge: false,
    shellFocus: m.shellFocus + 1,
    panes: { ...m.panes, [slot]: { ...idle, epoch: prev.epoch + 1 } },
    terminals: { ...m.terminals, [m.thread]: layout },
    shellPreview: null,
  };
}

export const projectUpdates = {
  OpenActions: Workspace.update("OpenActions", ($, { project, create }) => {
    const m = $.model;

    if (m.actionEditor.pending) return m;

    return $.evolve({
      modal: create ? "Edit action" : "Project actions",
      error: "",
      query: "",
      actionEditor: {
        ...emptyEditor,
        project,
        settings: m.data.scripts?.[project] ?? emptyScripts,
      },
    });
  }),
  EditScript: Workspace.update("EditScript", ($, { form, remove }) => {
    const m = $.model;

    if (m.actionEditor.pending) return m;

    return $.evolve({
      modal: remove ? "Delete action" : "Edit action",
      error: "",
      actionEditor: { ...m.actionEditor, form },
    });
  }),
  SaveScripts: Workspace.update("SaveScripts", ($, { mode, id }) => {
    const m = $.model;
    const editor = m.actionEditor;

    if (editor.pending || !m.online) return m;
    const { settings, project, form, imported } = editor;
    let items = [...settings.items];
    const i = items.findIndex((s) => s.id === id);

    if (mode === "import") items = mergeScripts(items, imported);
    else if (mode === "edit") {
      const script = {
        ...form,
        name: form.name.trim(),
        previewUrl: form.previewUrl.trim(),
        id: form.id || "local-" + (settings.revision + 1),
      };

      if (i < 0) items.push(script);
      else items[i] = script;
    } else if (i < 0) return m;
    else if (mode === "remove") items.splice(i, 1);
    else {
      const j = i + (mode === "up" ? -1 : 1);

      if (!items[j]) return m;
      [items[i], items[j]] = [items[j], items[i]];
    }

    const problem = issue(items);

    if (problem) return $.evolve({ error: problem });

    const request = ProjectRequest.cases.Save.make({
      project,
      items,
      revision: settings.revision,
    });

    return $.evolve({
      actionEditor: { ...editor, pending: true },
      error: "",
    }).run(SubmitAction.make({ request }));
  }),
  ScriptRequest: Workspace.update("ScriptRequest", ($, { request }) => {
    const m = $.model;

    if (m.actionEditor.pending || !m.online || m.busy) return m;

    return $.evolve({
      actionEditor: { ...m.actionEditor, pending: true },
      error: "",
    }).run(SubmitAction.make({ request }));
  }),
  ScriptResult: Workspace.update(
    "ScriptResult",
    ($, { project, reply, error }) => {
      const m = $.model;
      const actionEditor = { ...m.actionEditor, pending: false };

      if (!reply) return $.evolve({ actionEditor, error });

      if (ProjectReply.guards.Run(reply)) {
        if (m.thread !== reply.thread || !available(selected(m)))
          return $.evolve({ actionEditor });
        const next = openShell({ ...m, actionEditor }, reply.slot);

        if (!reply.preview) return next;

        const open = actionPreview(next, reply.preview);

        return $.evolve(open.model).run(open.request);
      }

      if (
        actionEditor.project !== project ||
        ![
          "Project actions",
          "Import actions",
          "Edit action",
          "Delete action",
        ].includes(m.modal)
      )
        return $.evolve({ actionEditor });

      if (ProjectReply.guards.Import(reply))
        return $.evolve({
          modal: "Import actions",
          actionEditor: { ...actionEditor, imported: reply.items },
        });

      return $.evolve({
        modal: "Project actions",
        actionEditor: { ...emptyEditor, project, settings: reply.settings },
      });
    },
  ),
  ActionShell: Workspace.update("ActionShell", ($, { slot }) => {
    const m = $.model;

    if (
      !m.runningShells.some(
        (s) => s.id === m.thread && s.slot === slot && s.action,
      )
    )
      return m;

    return openShell(m, slot);
  }),
};
