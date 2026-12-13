import type { Model } from "./model.ts";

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
const storage = "factory-code.shortcuts.v1";
const defaults = Object.fromEntries(shortcuts.map(([id, , key]) => [id, key]));
export function bindings(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? "{}");
    return Object.fromEntries(
      shortcuts.map(([id, , key]) => [
        id,
        typeof saved[id] === "string" ? saved[id] : key,
      ]),
    );
  } catch {
    return defaults;
  }
}
export function rebind(m: Model, key: string) {
  const conflict = shortcuts.find(
    ([id]) => id !== m.recording && m.keys[id] === key,
  );
  if (key && (conflict || /^mod\+[1-9]$/.test(key)))
    return {
      ...m,
      error:
        "Already assigned to " +
        (conflict?.[1] ?? "thread navigation") +
        ". Choose another shortcut.",
    };
  const keys = key ? { ...m.keys, [m.recording]: key } : defaults;
  try {
    localStorage.setItem(storage, JSON.stringify(keys));
  } catch {
    return { ...m, error: "Could not save shortcuts in local storage." };
  }
  return { ...m, keys, recording: "", error: "" };
}
export function chord(e: KeyboardEvent) {
  if (e.isComposing || e.defaultPrevented || (!e.metaKey && !e.ctrlKey))
    return "";
  const key = e.code.startsWith("Key")
    ? e.code.slice(3).toLowerCase()
    : e.code.startsWith("Digit")
      ? e.code.slice(5)
      : (
          {
            Slash: "/",
            Comma: ",",
            BracketLeft: "[",
            BracketRight: "]",
            Period: ".",
            Backquote: "`",
          } as Record<string, string>
        )[e.code];
  return key
    ? ["mod", e.altKey && "alt", e.shiftKey && "shift", key]
        .filter(Boolean)
        .join("+")
    : "";
}
const mac =
  window.factoryCodeDesktop?.mac ?? /Mac|iPhone|iPad/.test(navigator.platform);
export function formatKey(value: string) {
  return value
    .split("+")
    .map((part) =>
      part === "mod"
        ? mac
          ? "⌘"
          : "Ctrl"
        : part === "alt"
          ? mac
            ? "⌥"
            : "Alt"
          : part === "shift"
            ? mac
              ? "⇧"
              : "Shift"
            : part.toUpperCase(),
    )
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
