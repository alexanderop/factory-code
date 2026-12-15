import { Msg, set, type Model } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { Actions, Button, Icon } from "../../components/controls.ts";
import { aliases, formatKey, shortcuts } from "./shortcuts.ts";

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/⌘|\b(?:cmd|ctrl|control|meta)\b/g, "mod ")
    .replace(/⌥|\boption\b/g, "alt ")
    .replaceAll("⇧", "shift ")
    .replace(/[+\s]+/g, " ")
    .trim();
}

function fixedBindings(mac: boolean) {
  return [
    ["Jump to visible draft or thread", "mod+1–9", "Navigation"],
    ["Close", "Escape", "Navigation"],
    ["Send request", "Enter", "Composer"],
    ["New line", "shift+Enter", "Composer"],
    ["Insert a line break", "alt+Enter", "Composer"],
    ["Stash or restore a prompt", "mod+s", "Composer"],
    ["Recall sent messages", "↑ / ↓", "Composer"],
    ["Edit latest queued message", "alt+↑", "Composer"],
    ["Save the focused file", "mod+s", "File editor"],
    ["Open the selected file", "Enter", "File search"],
    ["Go up a folder", "Backspace", "File search"],
    ["Find in diff", "mod+f", "Diff search"],
    ["Next match", "Enter", "Diff search"],
    ["Previous match", "shift+Enter", "Diff search"],
    ["Previous or next image", "← / →", "Image preview"],
    ["Zoom in", "+", "Image preview"],
    ["Fit image", "0", "Image preview"],
    ["Terminal actions", "shift+F10", "Terminal"],
    ["Split horizontally", "mod+d", "Terminal"],
    ["Split vertically", "mod+shift+d", "Terminal"],
    ["New terminal group", "mod+n", "Terminal"],
    ["Close focused shell", "mod+w", "Terminal"],
    [
      "Previous or next shell",
      mac ? "mod+shift+[ / ]" : "mod+alt+[ / ]",
      "Terminal",
    ],
  ] as const;
}

interface Binding {
  label: string;
  key: string;
  id?: string;
  reset?: string;
}

function keyboardGroups(m: Model) {
  const filter = normalize(m.shortcutFilter);
  const words = filter.split(" ");
  const groups = new Map<string, Binding[]>();

  function add(group: string, row: Binding, extra = "") {
    const phrase = [group, row.label, extra, row.reset && "custom"]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const keys = normalize(row.key);

    if (!keys.includes(filter) && !words.every((word) => phrase.includes(word)))
      return;
    const rows = groups.get(group) ?? [];
    rows.push(row);
    groups.set(group, rows);
  }

  for (const [id, label, original, group] of shortcuts) {
    const key = m.keys[id] ?? original;
    add(
      group,
      { id, label, key, ...(key !== original && { reset: original }) },
      aliases[id],
    );
  }

  for (const [label, key, group] of fixedBindings(m.mac))
    add(group, { label, key });

  return groups;
}

export function keyboard(h: H, m: Model) {
  const groups = keyboardGroups(m);
  const clear = set("shortcutFilter", "");

  return h.div.class("key-list").children(
    h.div.class("key-search line").children(
      Icon(h, "Search", 16),
      h.input
        .attrs({
          "aria-label": "Search shortcuts",
          placeholder: "Search actions or keys…",
          spellcheck: "false",
          autocomplete: "off",
        })
        .onMount(focus({}))
        .on("focus", () => (m.recording ? set("recording", "") : undefined))
        .value(m.shortcutFilter)
        .on("input", (e) => set("shortcutFilter", e.value))
        .on(
          "keydown",
          (e) =>
            e.key === "Escape" && m.shortcutFilter && !e.composing
              ? clear
              : undefined,
          { preventDefault: true },
        ),
      !!m.shortcutFilter &&
        h.button
          .attrs({ type: "button", "aria-label": "Clear shortcut search" })
          .class("icon-only")
          .on("mousedown", () => clear, { preventDefault: true })
          .on("click", clear)
          .children(Icon(h, "X", 15)),
    ),
    !groups.size
      ? h.p
          .class("muted")
          .attr("role", "status")
          .children("No matching shortcuts.")
      : h.p
          .class("muted")
          .children(
            "Choose a shortcut, then press a new combination with " +
              (m.mac ? "⌘" : "Ctrl") +
              ". Esc cancels.",
          ),
    Array.from(groups, ([group, rows]) =>
      h.section.key(group).children(
        h.h4(group),
        rows.map(({ label, key, id, reset }) => {
          const recording = m.recording === id;
          const formatted = formatKey(m.mac, key) || "Unassigned";

          const conflict =
            reset && shortcuts.find(([other]) => m.keys[other] === reset);

          return h.div
            .key(label)
            .class("key-row")
            .children(
              h.span(label),
              h.div.class("line").children(
                id &&
                  reset &&
                  !recording &&
                  Button(h, {
                    label: "Reset " + label + " to " + formatKey(m.mac, reset),
                    variant: "icon",
                    icon: "RotateCcw",
                    disabled: !!conflict,
                    onClick: Msg.ResetKey({ id }),
                  }),
                id
                  ? h.button
                      .class("keycap", recording && "recording")
                      .attrs({
                        type: "button",
                        "aria-label": "Change " + label,
                        "aria-description": formatted,
                        "aria-pressed": String(recording),
                      })
                      .attr("data-recording", recording ? "true" : undefined)
                      .on("click", set("recording", recording ? "" : id))
                      .children(h.kbd(recording ? "Press keys…" : formatted))
                  : h.kbd(formatted),
              ),
              !recording &&
                conflict &&
                h.small(
                  formatKey(m.mac, reset) +
                    " is assigned to " +
                    conflict[1] +
                    ". Change that shortcut first.",
                ),
              recording &&
                m.error &&
                h.small.class("red").attr("role", "alert").children(m.error),
            );
        }),
      ),
    ),
    !m.shortcutFilter &&
      Actions(h).children(
        Button(h, {
          label: "Reset shortcuts",
          onClick: Msg.ResetKeys(),
          icon: "RefreshCw",
        }),
      ),
  );
}
