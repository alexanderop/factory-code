import type { Model } from "../../app/model.ts";

export const shortcuts = [
  ["palette", "Command palette", "mod+k"],
  ["new", "New thread", "mod+n"],
  ["add", "Add project", "mod+alt+o"],
  ["search", "Search threads", "mod+f"],
  ["sidebar", "Toggle sidebar", "mod+b"],
  ["panel", "Toggle factory panel", "mod+alt+b"],
  ["changes", "Toggle changes", "mod+d"],
  ["preview", "HTML preview", "mod+shift+j"],
  ["blueprint", "Blueprint", "mod+shift+b"],
  ["studio", "Edit factory", "mod+shift+e"],
  ["design", "Design with agent", "mod+alt+e"],
  ["defaults", "Global defaults", "mod+alt+g"],
  ["previous", "Previous thread", "mod+shift+["],
  ["next", "Next thread", "mod+shift+]"],
  ["history", "Run history", "mod+alt+h"],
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

  if (key && (conflict || /^mod\+[1-9]$/.test(key)))
    return {
      error:
        "Already assigned to " +
        (conflict?.[1] ?? "thread navigation") +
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
  return m.data.runs.filter(
    (r) =>
      (m.filter === "Archived" ? r.archived : !r.archived) &&
      (m.filter !== "Inbox" || r.status === "waiting") &&
      (!m.projectFilter || r.project === m.projectFilter),
  );
}

export function availableCommands(m: Model) {
  const r = m.data.runs.find((r) => r.id === m.thread);

  const p =
    m.data.projects.find((p) => p.id === (r?.project || m.project)) ??
    m.data.projects[0];

  return shortcuts.filter(([id]) => {
    if (id === "studio") return !!p;

    if (id === "blueprint" || id === "panel")
      return !!(r?.factory ?? p?.factory)?.path;

    if (id === "preview" && r?.remote) return r.entries.some((e) => !!e.card);

    if (id === "changes" || id === "preview") return !!r;

    return true;
  });
}
