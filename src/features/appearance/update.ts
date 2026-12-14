import { Predicate } from "effect";
import { Workspace } from "../../app/definition.ts";
import { SaveAppearance } from "../../app/ports.ts";
import { forget, saveTheme } from "./state.ts";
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
  EditTheme: Workspace.update("EditTheme", ($, { editor }) =>
    $.evolve({
      themeEditor: editor,
      modal: editor ? "Theme editor" : "Appearance",
      error: "",
    }),
  ),
  ImportTheme: Workspace.update("ImportTheme", ($, { source, error }) => {
    if ($.model.modal !== "Theme editor") return $.model;
    const parsed = error || readTheme(source);

    return Predicate.isString(parsed)
      ? $.evolve({ error: parsed })
      : $.evolve({
          themeEditor: { theme: parsed, source: "", original: null },
          error: "",
        });
  }),
  CommitTheme: Workspace.update("CommitTheme", ($) => {
    const e = $.model.themeEditor;

    if (!e) return $.model;

    if (!suitable(e.theme))
      return $.evolve({
        error:
          "Use dark backgrounds for a dark theme or pale backgrounds for a light theme.",
      });

    const appearance = saveTheme(
      $.model.appearance,
      e,
      "custom-" + crypto.randomUUID(),
    );

    if (Predicate.isString(appearance)) return $.evolve({ error: appearance });

    return $.evolve({
      appearance,
      modal: "Appearance",
      themeEditor: null,
      error: "",
    }).run(SaveAppearance.make({ appearance }));
  }),
  RemoveTheme: Workspace.update("RemoveTheme", ($) => {
    const original = $.model.themeEditor?.original;

    if (!original || $.model.modal !== "Remove theme") return $.model;

    if (
      JSON.stringify(
        $.model.appearance.custom.find((c) => c.id === original.id),
      ) !== JSON.stringify(original)
    )
      return $.evolve({
        error: "Theme changed in another tab. Reopen it before removing.",
      });
    const appearance = forget($.model.appearance, original.id);

    return $.evolve({
      appearance,
      modal: "Appearance",
      themeEditor: null,
      error: "",
    }).run(SaveAppearance.make({ appearance }));
  }),
};
