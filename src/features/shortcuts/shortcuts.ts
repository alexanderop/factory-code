import { currentSurface } from "../workspacePanel/state.ts";
import { canChooseModels } from "../models/catalog.ts";
import { canOpenTerminal } from "../terminal/layout.ts";
import { canChooseMode } from "../permissions/state.ts";
import { firstQueued } from "../threads/steering.ts";
import { workspaces } from "../../../shared/contracts.ts";
import { unread } from "../../../shared/attention.ts";
import { linkedPulls } from "../../../shared/linkedPulls.ts";
import { groups } from "../threads/organization.ts";
import type { Model } from "../../app/model.ts";

export const shortcuts = [
  ["palette", "Command palette", "mod+k"],
  ["reference", "Copy link or thread", "mod+shift+c"],
  ["number", "Copy PR number", "mod+shift+k"],
  ["new", "New thread", "mod+n"],
  ["newHere", "New thread in current project", "mod+shift+n"],
  ["sendQueued", "Send first queued message now", "mod+shift+enter"],
  ["permissions", "Permissions", "mod+shift+a"],
  ["models", "Choose models", "mod+shift+m"],
  ["reasoning", "Pick reasoning", "mod+alt+shift+e"],
  ["effortUp", "Increase reasoning effort", "mod+alt+."],
  ["effortDown", "Decrease reasoning effort", "mod+alt+,"],
  ["scratch", "New thread without a project", "mod+alt+n"],
  ["add", "Add project", "mod+alt+o"],
  ["search", "Search threads", "mod+f"],
  ["findThread", "Find in thread", "mod+shift+f"],
  ["sidebar", "Toggle sidebar", "mod+b"],
  ["panel", "Toggle right panel", "mod+alt+b"],
  ["files", "Browse files", "mod+alt+p"],
  ["browser", "Toggle browser", "mod+alt+r"],
  ["terminal", "Toggle terminal", "mod+`"],
  ["changes", "Toggle changes", "mod+d"],
  ["preview", "HTML preview", "mod+shift+j"],
  ["blueprint", "Blueprint", "mod+shift+b"],
  ["studio", "Edit factory", "mod+shift+e"],
  ["design", "Design with agent", "mod+alt+e"],
  ["defaults", "Global defaults", "mod+alt+g"],
  ["nextUnread", "Next unread thread", "mod+alt+u"],
  ["previous", "Previous thread", "mod+shift+["],
  ["next", "Next thread", "mod+shift+]"],
  ["undoSidebar", "Undo sidebar action", "mod+z"],
  ["snooze", "Snooze or wake thread", "mod+alt+s"],
  ["history", "Run history", "mod+alt+h"],
  ["theme", "Change theme", "mod+alt+a"],
  ["appearance", "Change appearance", "mod+alt+shift+a"],
  ["usage", "Usage", "mod+u"],
  ["settings", "Settings", "mod+,"],
  ["keys", "Keyboard shortcuts", "mod+/"],
] as const;

export type CommandId = (typeof shortcuts)[number][0];

export const defaultKeys = Object.fromEntries(
  shortcuts.map(([id, , key]) => [id, key]),
);

export function rebind(m: Model, key: string) {
  const conflict = shortcuts.find(
    ([id]) => id !== m.recording && m.keys[id] === key,
  );

  if (key && (conflict || key === "mod+enter" || /^mod\+[1-9]$/.test(key)))
    return {
      error:
        "Already assigned to " +
        (conflict?.[1] ??
          (key === "mod+enter" ? "the composer" : "thread navigation")) +
        ". Choose another shortcut.",
    };
  const keys = key ? { ...m.keys, [m.recording]: key } : defaultKeys;

  return { keys };
}

function modifierLabels(mac: boolean) {
  return new Map([
    ["mod", mac ? "⌘" : "Ctrl"],
    ["alt", mac ? "⌥" : "Alt"],
    ["shift", mac ? "⇧" : "Shift"],
  ]);
}

const macLabels = modifierLabels(true);
const otherLabels = modifierLabels(false);

export function formatKey(mac: boolean, value: string) {
  const labels = mac ? macLabels : otherLabels;

  return value
    .split("+")
    .map((part) => labels.get(part) ?? part.toUpperCase())
    .join(mac ? " " : " + ");
}

export function visibleRuns(m: Model) {
  return groups(m).flatMap((group) => group.visible);
}

export function currentPull(m: Model) {
  if (
    (m.section === "Pull requests" || currentSurface(m) === "Pull requests") &&
    m.pulls.item
  )
    return { repo: m.pulls.repo, number: m.pulls.item.number };
  const run = m.data.runs.find((r) => r.id === m.thread);

  return run && linkedPulls(run)[0];
}

export function availableCommands(m: Model) {
  const r = m.data.runs.find((r) => r.id === m.thread);

  const p =
    workspaces(m.data).find((p) => p.id === (r?.project || m.project)) ??
    m.data.projects[0];

  return shortcuts.filter(([id]) => {
    if (id === "permissions") return canChooseMode(m);

    if (id === "sendQueued") return !!firstQueued(m);

    if (id === "terminal") return canOpenTerminal(m);

    if (id === "browser" || id === "files")
      return (
        !!r &&
        (!r.remote || !!r.paired?.workspace) &&
        !r.cloud &&
        (!r.missing || id === "browser")
      );

    if (["models", "reasoning", "effortUp", "effortDown"].includes(id)) {
      if (!canChooseModels(m)) return false;

      if (id === "models") return true;

      if (r?.remote || m.runner !== "local") return false;

      return (
        !m.comparisons.length && ["codex", "claude-code"].includes(m.provider)
      );
    }

    if (id === "findThread") return !!r;

    if (id === "number") return !!currentPull(m);

    if (id === "reference") return !!r || !!currentPull(m);

    if (id === "nextUnread")
      return m.data.runs.some(
        (r) =>
          !r.sideChat &&
          unread(r) &&
          (!m.projectFilter || r.project === m.projectFilter),
      );

    if (id === "undoSidebar") return !!m.receipts.length || !!m.discards.length;

    if (id === "snooze" && r?.sideChat) return false;

    if (id === "snooze")
      return (
        !!r && !r.archived && !r.organization?.settled && r.status !== "waiting"
      );

    if (id === "scratch") return !!m.data.scratch;

    if (id === "studio" || id === "design")
      return !!p && (!p.folder || m.section === "Global Studio");

    if (id === "changes") return !!r && !r.folder;

    if (id === "panel") return r ? !r.cloud : m.runner === "local";

    if (id === "blueprint") return !!(r?.factory ?? p?.factory)?.path;

    if (id === "preview" && r?.remote) return r.entries.some((e) => !!e.card);

    if (id === "preview") return !!r;

    return true;
  });
}
