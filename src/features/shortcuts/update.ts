import { pathQuery } from "../../../shared/projectPicker.ts";
import { firstQueued } from "../threads/steering.ts";
import { cycle } from "../appearance/state.ts";
import { SaveAppearance } from "../../app/ports.ts";
import { undoDrafts } from "../drafts/sessions.ts";
import { Action } from "../../../shared/contracts.ts";
import { Request, TurnRequest, SteerRequest } from "../../app/ports.ts";
import { pullUrl } from "../../../shared/linkedPulls.ts";
import type { Model } from "../../app/model.ts";
import { Workspace } from "../../app/definition.ts";
import { defaultKeys, formatKey, rebind, currentPull } from "./shortcuts.ts";
import { SaveKeys, CopyLink } from "../../app/ports.ts";
import { execute } from "./commands.ts";

function copyCommand(m: Model, command: string) {
  if (!m.loaded || m.busy || (command !== "reference" && command !== "number"))
    return;
  const pull = currentPull(m);

  if (pull)
    return CopyLink.make({
      fragment: command === "number" ? "#" + pull.number : pullUrl(pull),
      literal: true,
    });

  if (m.thread && command === "reference")
    return CopyLink.make({ fragment: "threads/" + m.thread });
}

function undo(m: Model) {
  if (m.busy || !m.online || !m.receipts.length) return;

  return Request.make({
    action: Action.cases.UndoSidebar.make({
      tokens: m.receipts.map((r) => r.token),
    }),
  });
}

export const shortcutUpdates = {
  Shortcut: Workspace.update("Shortcut", ($, { command }) => {
    if (command === "appearance") {
      const appearance = cycle($.model.appearance);

      return $.evolve({ appearance, modal: "", query: "", error: "" }).run(
        SaveAppearance.make({ appearance }),
      );
    }

    if (command === "undoSidebar") {
      if ($.model.discards.length) return undoDrafts($.model);
      const request = undo($.model);

      return request
        ? $.evolve({ busy: true, modal: "", error: "", receipts: [] }).run(
            request,
          )
        : $.model;
    }

    if (command === "sendQueued") {
      const action = firstQueued($.model);

      if (!action) return $.model;

      return Action.guards.Steer(action)
        ? $.evolve({
            steeringPending: { ...$.model.steeringPending, [action.id]: true },
            modal: "",
            error: "",
          }).run(SteerRequest.make({ action }))
        : $.evolve({
            queuePending: { ...$.model.queuePending, [action.id]: true },
            modal: "",
            error: "",
          }).run(TurnRequest.make({ action }));
    }

    const copy = copyCommand($.model, command);

    return copy ? $.run(copy) : execute($.model, command);
  }),
  Key: Workspace.update("Key", ($, { chord }) => {
    const m = $.model;

    if (m.recording) {
      const result = rebind(m, chord);

      return result.keys
        ? $.run(SaveKeys.make({ keys: result.keys }))
        : $.evolve({ error: result.error });
    }

    const command =
      Object.keys(m.keys).find((id) => m.keys[id] === chord) ?? chord;

    if (command === "appearance") {
      const appearance = cycle(m.appearance);

      return $.evolve({
        appearance,
        modal: m.modal === "Command palette" ? "" : m.modal,
        error: "",
      }).run(SaveAppearance.make({ appearance }));
    }

    if (
      m.modal === "New thread in" &&
      !pathQuery(m.path) &&
      (command === "scratch" || command === "add")
    )
      return execute(m, command);

    if (m.modal && !(m.modal === "Command palette" && command === "palette"))
      return m;

    if (command === "undoSidebar") {
      if (m.discards.length) return undoDrafts(m);
      const request = undo(m);

      return request
        ? $.evolve({ busy: true, error: "", receipts: [] }).run(request)
        : m;
    }

    const copy = copyCommand(m, command);

    return copy ? $.run(copy) : execute(m, command);
  }),
  ResetKey: Workspace.update("ResetKey", ($, { id }) => {
    const key = defaultKeys[id];

    if (!key) return $.model;
    const result = rebind($.model, key, id);

    return result.keys
      ? $.run(SaveKeys.make({ keys: result.keys }))
      : $.evolve({
          recording: "",
          error:
            "Cannot restore " +
            formatKey($.model.mac, key) +
            ". " +
            result.error,
        });
  }),
  ResetKeys: Workspace.update("ResetKeys", ($) =>
    $.run(SaveKeys.make({ keys: defaultKeys })),
  ),
  KeysSaved: Workspace.update("KeysSaved", ($, { keys }) =>
    $.evolve({ keys, recording: "", error: "" }),
  ),
  KeysFailed: Workspace.update("KeysFailed", ($) =>
    $.evolve({ error: "Could not save shortcuts in local storage." }),
  ),
};
