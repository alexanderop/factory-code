import { Workspace } from "../../app/definition.ts";
import { edit } from "./edit.ts";
import { designForm } from "./setup.ts";
import { studioTarget } from "../../app/model.ts";

export const studioUpdates = {
  CopyPStack: Workspace.update("CopyPStack", ($, { global }) => {
    const m = $.model;
    const id = global ? "global" : m.project;

    if (!m.data.pstack || m.busy) return m;

    if (m.edits.some((e) => e.id === id))
      return $.evolve({
        error: "Save or reset the existing Studio draft first.",
      });

    const copy = {
      id,
      revision: "new-pstack",
      original: "",
      source: m.data.pstack.source.replace("name: PStack", "name: My PStack"),
    };

    return edit(
      { ...m, edits: [...m.edits, copy], detail: "" },
      global ? "global" : "project",
    );
  }),
  Edit: Workspace.update("Edit", ($) => edit($.model)),
  EditLocal: Workspace.update("EditLocal", ($) => edit($.model, "project")),
  EditGlobal: Workspace.update("EditGlobal", ($) => edit($.model, "global")),
  Design: Workspace.update("Design", ($, { scope, idea }) =>
    $.evolve(designForm($.model, scope, idea)),
  ),
  Trace: Workspace.update("Trace", ($, { trail }) =>
    $.evolve({ trail, studioTab: "Routes", insertFrom: "" }),
  ),
  Insert: Workspace.update("Insert", ($, { from }) =>
    $.evolve({ insertFrom: from, insertName: "", error: "" }),
  ),
  OpenProposal: Workspace.update("OpenProposal", ($, { proposal }) => {
    const m = edit($.model, proposal.scope),
      p = studioTarget(m);

    if (!p.factory || p.revision !== proposal.revision)
      return $.evolve({
        error:
          "The factory has changed since this proposal. Ask the agent to inspect it again.",
      });
    const draft = m.edits.find((e) => e.id === p.id);

    if (draft && draft.source !== proposal.source)
      return $.evolve({
        error:
          "There is an unsaved draft in Studio. Save or reset it before opening this proposal.",
      });

    return {
      ...m,
      edits: draft
        ? m.edits
        : [
            ...m.edits,
            {
              id: p.id,
              revision: p.revision,
              source: proposal.source,
              original: p.revision === "new" ? "" : p.factory.source,
            },
          ],
    };
  }),
  ChangeSource: Workspace.update("ChangeSource", ($, { source, stage }) => {
    const m = $.model,
      p = studioTarget(m);

    if (!p.factory || m.busy) return m;

    const base = m.edits.find((e) => e.id === p.id) ?? {
      id: p.id,
      revision: p.revision,
      original: p.revision === "new" ? "" : p.factory.source,
    };

    const others = m.edits.filter((e) => e.id !== p.id);

    return $.evolve({
      trail: [],
      editStage: stage ?? m.editStage,
      insertFrom: "",
      studioTab: m.studioTab === "Saved" ? "Stages" : m.studioTab,
      edits:
        base.revision !== "new" && source === base.original
          ? others
          : [...others, { ...base, source }],
      error: "",
    });
  }),
  ResetSource: Workspace.update("ResetSource", ($) =>
    $.evolve({
      trail: [],
      edits: $.model.edits.filter((e) => e.id !== studioTarget($.model).id),
      studioTab: "Stages",
      insertFrom: "",
      error: "",
    }),
  ),
};
