import { Button, Icon, Property, Actions } from "../../components/controls.ts";
import { Msg, set, type Model } from "../../app/model.ts";
import { TextInput, focus, type H } from "../../app/ui.ts";
import { shortcuts, availableCommands, formatKey } from "./shortcuts.ts";

export function palette(h: H, m: Model) {
  const query = m.query.trim().toLowerCase();

  const commands = availableCommands(m).filter(
    ([id, label]) => id !== "palette" && label.toLowerCase().includes(query),
  );

  const threads = m.data.runs.filter((r) =>
    r.title.toLowerCase().includes(query),
  );

  return h.div.class("palette").children(
    TextInput(h, "query", "Search commands and threads", m.query).onMount(
      focus({}),
    ),
    commands.length > 0 && h.h4("Commands"),
    commands.map(([id, label]) =>
      h.button
        .class("command-item")
        .on("click", Msg.Shortcut({ command: id }))
        .children(
          Icon(h, "ChevronRight", 14),
          h.span(label),
          h.kbd(formatKey(m.mac, m.keys[id])),
        ),
    ),
    threads.length > 0 && h.h4("Threads"),
    threads.map((r) =>
      h.button
        .class("command-item")
        .on("click", Msg.Select({ id: r.id }))
        .children(
          Icon(h, "MessageSquare", 14),
          h.span.class("truncate").children(r.title),
          h.small(m.data.projects.find((p) => p.id === r.project)?.name ?? ""),
        ),
    ),
    !threads.length &&
      !commands.length &&
      h.p("No matching commands or threads."),
  );
}

export function keyboard(h: H, m: Model) {
  return h.div.class("key-list").children(
    h.p
      .class("muted")
      .children(
        "Select a shortcut and press a new combination with ⌘ or Ctrl. Escape cancels. Changes stay on this device.",
      ),
    shortcuts.map(([id, label]) =>
      h.div.class("apart key-row").children(
        h.span(label),
        h.button
          .class("keycap", m.recording === id && "recording")
          .attr("aria-label", "Change " + label)
          .attr("data-recording", m.recording === id ? "true" : undefined)
          .on("click", set("recording", m.recording === id ? "" : id))
          .children(
            h.kbd(
              m.recording === id ? "Press keys…" : formatKey(m.mac, m.keys[id]),
            ),
          ),
        m.recording === id && m.error && h.small.class("red").children(m.error),
      ),
    ),
    Property(h, "Jump to visible thread", formatKey(m.mac, "mod+1–9")),
    Property(h, "Send request", "Enter"),
    Property(h, "New line", "Shift + Enter"),
    Property(h, "Close", "Escape"),
    Actions(h).children(
      Button(h, {
        label: "Reset shortcuts",
        onClick: Msg.ResetKeys(),
        icon: "RefreshCw",
      }),
    ),
  );
}
