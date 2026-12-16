import { Schema as S } from "effect";
import { Slot } from "./terminal.ts";

export const ActionIcon = S.Literals([
  "play",
  "test",
  "lint",
  "configure",
  "build",
  "debug",
]);

const definition = {
  name: S.String.check(S.isMaxLength(80)),
  command: S.String.check(S.isMaxLength(8192)),
  icon: ActionIcon,
  runOnWorktreeCreate: S.Boolean,
  async: S.Boolean,
  runOnSettle: S.Boolean,
  stopOnSettle: S.Boolean,
  previewUrl: S.String.check(S.isMaxLength(2048)),
  autoOpenPreview: S.Boolean,
};

export const Script = S.Struct({
  ...definition,
  id: S.String.check(S.isMaxLength(64)),
  shortcut: S.String,
});

export type Script = typeof Script.Type;

export const scripts = S.Array(Script).check(S.isMaxLength(50));
export const ScriptSettings = S.Struct({ revision: S.Int, items: scripts });

export type ScriptSettings = typeof ScriptSettings.Type;

export const emptyScripts: ScriptSettings = { revision: 0, items: [] };
export const Catalog = S.Record(S.String, ScriptSettings);

export type Catalog = typeof Catalog.Type;

export const scriptDefaults: Script = {
  id: "",
  name: "",
  command: "",
  icon: "play",
  shortcut: "",
  runOnWorktreeCreate: false,
  async: true,
  runOnSettle: false,
  stopOnSettle: false,
  previewUrl: "",
  autoOpenPreview: false,
};

export const ProjectRequest = S.TaggedUnion({
  Import: { project: S.String },
  Save: { project: S.String, revision: S.Int, items: scripts },
  Run: {
    project: S.String,
    revision: S.Int,
    thread: S.String,
    workspace: S.String,
    script: S.String,
  },
});

export type ProjectRequest = typeof ProjectRequest.Type;

export const ProjectReply = S.TaggedUnion({
  Import: { items: scripts },
  Save: { settings: ScriptSettings },
  Run: { thread: S.String, slot: Slot, preview: S.String },
});

export type ProjectReply = typeof ProjectReply.Type;

export function issue(items: readonly Script[]) {
  if (items.length > 50) return "Use up to 50 actions per project.";

  const ids = new Set<string>(),
    names = new Set<string>(),
    shortcuts = new Set<string>();

  for (const action of items) {
    const name = action.name.trim().toLowerCase();

    if (!name || action.name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(name))
      return "Give each action a name of up to 80 characters.";

    if (
      !action.command.trim() ||
      action.command.length > 8192 ||
      action.command.includes("\0")
    )
      return "Enter a command of up to 8,192 characters.";

    if (!/^[a-z0-9-]{1,64}$/i.test(action.id) || ids.has(action.id))
      return "Each action needs a unique ID.";

    if (names.has(name)) return "An action with this name already exists.";

    if (
      action.shortcut &&
      (!/^mod\+(?:alt\+)?(?:shift\+)?(?:[a-z0-9,./\x60[\]]|enter|f(?:[1-9]|1\d|2[0-4])|arrow(?:up|right|down|left))$/.test(
        action.shortcut,
      ) ||
        shortcuts.has(action.shortcut))
    )
      return "Choose an unused project shortcut.";

    if (action.previewUrl || action.autoOpenPreview) {
      const url = URL.parse(action.previewUrl);

      if (
        !url ||
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        action.previewUrl.length > 2048
      )
        return "Enter an HTTP or HTTPS preview URL without credentials.";
    }

    ids.add(action.id);
    names.add(name);
    shortcuts.add(action.shortcut);
  }

  return "";
}

export const ImportFile = S.Struct({
  scripts: S.Array(
    S.Struct({
      name: definition.name,
      command: definition.command,
      icon: S.optionalKey(ActionIcon),
      runOnWorktreeCreate: S.optionalKey(S.Boolean),
      async: S.optionalKey(S.Boolean),
      runOnSettle: S.optionalKey(S.Boolean),
      stopOnSettle: S.optionalKey(S.Boolean),
      previewUrl: S.optionalKey(definition.previewUrl),
      autoOpenPreview: S.optionalKey(S.Boolean),
    }),
  ).check(S.isMinLength(1), S.isMaxLength(50)),
});
