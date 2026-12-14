import { Workspace } from "../../app/definition.ts";
import { projectOf } from "../../app/model.ts";
import { blankDraft, discard, openDraft, syncDraft } from "./sessions.ts";

export const draftUpdates = {
  DraftError: Workspace.update("DraftError", ($, { message }) =>
    $.evolve({ error: message }),
  ),
  DraftMenu: Workspace.update("DraftMenu", ($, { key }) =>
    $.model.busy
      ? $.model
      : $.evolve({ modal: "Draft options", draftMenu: key }),
  ),
  OpenDraft: Workspace.update("OpenDraft", ($, { key }) =>
    $.model.busy ? $.model : openDraft($.model, key),
  ),
  BlankDraft: Workspace.update("BlankDraft", ($) => {
    const m = $.model;

    return m.busy
      ? m
      : blankDraft(m, m.projectFilter || projectOf(m).id, m.draftGroup);
  }),
  DiscardDraft: Workspace.update("DiscardDraft", ($, { key }) =>
    discard($.model, key),
  ),
  SyncDraft: Workspace.update("SyncDraft", ($, { key, draft, conflict }) =>
    syncDraft($.model, key, draft, conflict),
  ),
};
