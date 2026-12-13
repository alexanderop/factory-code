import { Workspace } from "../../app/definition.ts";
import { defaultKeys, rebind } from "./shortcuts.ts";
import { SaveKeys } from "../../app/ports.ts";
import { execute } from "./commands.ts";

export const shortcutUpdates = {
  Shortcut: Workspace.update("Shortcut", ($, { command }) =>
    execute($.model, command),
  ),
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

    if (m.modal && !(m.modal === "Command palette" && command === "palette"))
      return m;

    return execute(m, command);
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
