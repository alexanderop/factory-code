import { Msg, set, send, selected, type Model } from "./model.ts";
import { ui, focus, type H } from "./ui.ts";
import { shortcuts, availableCommands, formatKey } from "./shortcuts.ts";
import type { HtmlCard, Run } from "./contracts.ts";

export function palette(h: H, m: Model) {
  const { input, icon } = ui(h);
  const query = m.query.trim().toLowerCase();
  const commands = availableCommands(m).filter(
    ([id, label]) => id !== "palette" && label.toLowerCase().includes(query),
  );
  const threads = m.data.runs.filter((r) =>
    r.title.toLowerCase().includes(query),
  );
  return h.div.class("palette").children(
    input("query", "Search commands and threads", m.query).onMount(focus({})),
    commands.length > 0 && h.h4("Commands"),
    commands.map(([id, label]) =>
      h.button
        .class("command-item")
        .on("click", Msg.Shortcut({ command: id }))
        .children(
          icon("ChevronRight", 14),
          h.span(label),
          h.kbd(formatKey(m.keys[id])),
        ),
    ),
    threads.length > 0 && h.h4("Threads"),
    threads.map((r) =>
      h.button
        .class("command-item")
        .on("click", Msg.Select({ id: r.id }))
        .children(
          icon("MessageSquare", 14),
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
  const { button, row } = ui(h);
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
            h.kbd(m.recording === id ? "Press keys…" : formatKey(m.keys[id])),
          ),
        m.recording === id && m.error && h.small.class("red").children(m.error),
      ),
    ),
    row("Jump to visible thread", formatKey("mod+1–9")),
    row("Send request", "Enter"),
    row("New line", "Shift + Enter"),
    row("Close", "Escape"),
    h.div
      .class("actions")
      .children(button("Reset shortcuts", Msg.ResetKeys(), "RefreshCw", "btn")),
  );
}
export function addHtml(h: H, m: Model) {
  const r = selected(m);
  if (!r) return h.p("Select a thread first.");
  const { input, button } = ui(h);
  return h.div.class("add-html").children(
    h.p(
      "Attach a self-contained HTML page to this thread. Inline scripts run in a sandbox. Use inline styles and data images.",
    ),
    input("title", "Preview title", m.title).onMount(focus({})),
    h.textarea
      .class("input")
      .attrs({
        rows: "10",
        "aria-label": "HTML source",
        placeholder: "<h2>My preview</h2>",
        spellcheck: "false",
      })
      .value(m.html)
      .on("input", (e) => set("html", e.value)),
    r.status === "running" &&
      h.p("Wait for the current stage to finish before adding HTML."),
    h.div.class("actions").children(
      button("Cancel", Msg.Close()),
      button(
        "Add to thread",
        send({
          _tag: "AttachHtml",
          id: r.id,
          card: {
            title: m.title.trim() || "HTML preview",
            html: m.html,
            height: 320,
          },
        }),
        "Plus",
        "btn primary",
        !m.html.trim() || m.busy || !m.online || r.status === "running",
      ),
    ),
  );
}
export function preview(
  h: H,
  m: Model,
  run: Run,
  index: number,
  card: HtmlCard,
) {
  const { icon, button } = ui(h);
  const id = String(index),
    expanded = m.expanded === id,
    source = m.codeIndex === id;
  return h.article
    .key(id)
    .class("html-preview", expanded && "expanded")
    .children(
      h.div
        .class("html-head line")
        .children(
          icon("CodeXml", 16),
          h.strong.class("truncate").children(card.title),
          h.div
            .class("right")
            .children(
              button(
                source ? "Preview" : "Source",
                set("codeIndex", source ? "" : id),
                undefined,
                "plain",
              ),
              button(
                expanded ? "Collapse preview" : "Expand preview",
                set("expanded", expanded ? "" : id),
                expanded ? "X" : "ArrowUpRight",
                "icon-only",
              ),
            ),
        ),
      h.iframe.class(source ? "source-hidden" : "").attrs({
        title: card.title,
        sandbox: "allow-scripts",
        referrerpolicy: "no-referrer",
        src: "/api/html/" + run.id + "/" + id,
        height: String(card.height),
      }),
      source && h.pre.class("scroll").children(card.html),
    );
}
