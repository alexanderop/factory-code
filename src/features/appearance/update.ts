import { Predicate } from "effect";
import { Workspace } from "../../app/definition.ts";
import { SaveAppearance } from "../../app/ports.ts";
import { projectOf } from "../../app/model.ts";
import { forget, saveTheme, unchanged } from "./state.ts";
import { suitable } from "./palette.ts";
import { readTheme } from "./exchange.ts";

export const appearanceUpdates = {
  Appearance: Workspace.update("Appearance", ($, { appearance }) =>
    $.evolve({ appearance, error: "" }).run(
      SaveAppearance.make({ appearance }),
    ),
  ),
  SystemAppearance: Workspace.update("SystemAppearance", ($, { dark }) =>
    $.evolve({ systemDark: dark }),
  ),
  AppearanceSync: Workspace.update(
    "AppearanceSync",
    ($, { appearance, systemDark }) => $.evolve({ appearance, systemDark }),
  ),
  AppearanceSaved: Workspace.update("AppearanceSaved", ($, { error }) =>
    error ? $.evolve({ error }) : $.model,
  ),
  ThemeSaved: Workspace.update("ThemeSaved", ($, { appearance }) =>
    $.model.modal === "Theme editor"
      ? $.evolve({
          appearance,
          modal: "Appearance",
          themeEditor: null,
          error: "",
        })
      : $.evolve({ appearance }),
  ),
  EditTheme: Workspace.update("EditTheme", ($, { editor }) =>
    $.evolve({
      themeEditor: editor,
      modal: editor ? "Theme editor" : "Appearance",
      error: "",
    }),
  ),
  ImportTheme: Workspace.update("ImportTheme", ($, { source }) => {
    const parsed = readTheme(source);

    return Predicate.isString(parsed)
      ? $.evolve({ error: parsed })
      : $.evolve({
          modal: "Theme editor",
          themeEditor: { theme: parsed, source: "", original: null },
          error: "",
        });
  }),
  CommitTheme: Workspace.update("CommitTheme", ($, { editor: e, id }) => {
    if ($.model.modal !== "Theme editor") return $.model;

    if (!suitable(e.theme))
      return $.evolve({
        error:
          "Use dark backgrounds for a dark theme or pale backgrounds for a light theme.",
      });

    const appearance = saveTheme(
      $.model.appearance,
      e,
      id,
      projectOf($.model).id,
    );

    if (Predicate.isString(appearance)) return $.evolve({ error: appearance });

    return $.run(SaveAppearance.make({ appearance, finishEditor: true }));
  }),
  RemoveTheme: Workspace.update("RemoveTheme", ($, { original }) => {
    if ($.model.modal !== "Theme editor") return $.model;

    if (!unchanged($.model.appearance, original))
      return $.evolve({
        error: "Theme changed in another tab. Reopen it before removing.",
      });
    const appearance = forget($.model.appearance, original.id);

    return $.run(SaveAppearance.make({ appearance, finishEditor: true }));
  }),
};
