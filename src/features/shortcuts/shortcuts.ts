import { historyTarget } from "../threads/history.ts";
import { currentSurface, canReopenTab } from "../workspacePanel/state.ts";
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
  ["palette", "Command palette", "mod+k", "Threads and projects"],
  ["reference", "Copy link or thread", "mod+shift+c", "Workspace"],
  ["number", "Copy PR number", "mod+shift+k", "Workspace"],
  ["new", "New thread", "mod+n", "Threads and projects"],
  [
    "newHere",
    "New thread in current project",
    "mod+shift+n",
    "Threads and projects",
  ],
  [
    "sendQueued",
    "Send first queued message now",
    "mod+shift+enter",
    "Agent and messages",
  ],
  ["permissions", "Permissions", "mod+shift+a", "Agent and messages"],
  ["models", "Choose models", "mod+shift+m", "Agent and messages"],
  ["reasoning", "Pick reasoning", "mod+alt+shift+e", "Agent and messages"],
  ["effortUp", "Increase reasoning effort", "mod+alt+.", "Agent and messages"],
  [
    "effortDown",
    "Decrease reasoning effort",
    "mod+alt+,",
    "Agent and messages",
  ],
  [
    "scratch",
    "New thread without a project",
    "mod+alt+n",
    "Threads and projects",
  ],
  ["add", "Add project", "mod+alt+o", "Threads and projects"],
  ["search", "Search threads", "mod+f", "Threads and projects"],
  ["findThread", "Find in thread", "mod+shift+f", "Threads and projects"],
  ["sidebar", "Toggle sidebar", "mod+b", "Workspace"],
  ["panel", "Toggle right panel", "mod+alt+b", "Workspace"],
  ["reopenTab", "Reopen closed workspace tab", "mod+shift+t", "Workspace"],
  ["files", "Browse files", "mod+alt+p", "Workspace"],
  ["browser", "Toggle browser", "mod+alt+r", "Workspace"],
  ["terminal", "Toggle terminal", "mod+`", "Workspace"],
  ["changes", "Toggle changes", "mod+d", "Workspace"],
  ["preview", "HTML preview", "mod+shift+j", "Workspace"],
  ["blueprint", "Blueprint", "mod+shift+b", "Factory"],
  ["studio", "Edit factory", "mod+shift+e", "Factory"],
  ["design", "Design with agent", "mod+alt+e", "Factory"],
  ["defaults", "Global defaults", "mod+alt+g", "Factory"],
  ["nextUnread", "Next unread thread", "mod+alt+u", "Threads and projects"],
  ["back", "Go back in chats", "mod+[", "Threads and projects"],
  ["forward", "Go forward in chats", "mod+]", "Threads and projects"],
  ["previous", "Previous thread", "mod+shift+[", "Threads and projects"],
  ["next", "Next thread", "mod+shift+]", "Threads and projects"],
  ["undoSidebar", "Undo sidebar action", "mod+z", "Threads and projects"],
  ["snooze", "Snooze or wake thread", "mod+alt+s", "Threads and projects"],
  ["history", "Run history", "mod+alt+h", "Threads and projects"],
  ["theme", "Change theme", "mod+alt+a", "App and settings"],
  ["appearance", "Change appearance", "mod+alt+shift+a", "App and settings"],
  ["usage", "Usage", "mod+u", "App and settings"],
  ["settings", "Settings", "mod+,", "App and settings"],
  ["keys", "Keyboard shortcuts", "mod+/", "App and settings"],
] as const;

export type CommandId = (typeof shortcuts)[number][0];

export const aliases: Partial<Record<CommandId, string>> = {
  permissions: "full access sandbox approvals this thread",
  reopenTab: "restore undo last right panel surface",
  back: "thread draft navigation history",
  forward: "thread draft navigation history",
  newHere: "chat create draft current project",
  new: "choose pick select project",
  scratch: "no project scratch chat",
  add: "open import folder repository clone directory url browse",
  theme: "color colours theme",
  files: "go to file explorer",
  settings: "open preferences",
  keys: "keybindings hotkeys",
  terminal: "shell console",
  studio: "workflow yaml editor",
  changes: "git diff",
};

export const defaultKeys = Object.fromEntries(
  shortcuts.map(([id, , key]) => [id, key]),
);

export function rebind(m: Model, key: string, command = m.recording) {
  const conflict = shortcuts.find(
    ([id]) => id !== command && m.keys[id] === key,
  );

  if (key && (conflict || key === "mod+enter" || /^mod\+[1-9]$/.test(key)))
    return {
      error:
        "Already assigned to " +
        (conflict?.[1] ??
          (key === "mod+enter" ? "the composer" : "thread navigation")) +
        ". Choose another shortcut.",
    };

  return { keys: { ...m.keys, [command]: key } };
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
  if (value === "+") return value;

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
    if (id === "back" || id === "forward") return !!historyTarget(m, id);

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

    if (id === "reopenTab") return canReopenTab(m);

    if (id === "blueprint") return !!(r?.factory ?? p?.factory)?.path;

    if (id === "preview" && r?.remote) return r.entries.some((e) => !!e.card);

    if (id === "preview") return !!r;

    return true;
  });
}
