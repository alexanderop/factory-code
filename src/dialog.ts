import { type H, ui, threadList, focus, active, statusLabel } from "./ui.ts";
import { keyboard, palette, addHtml } from "./extras.ts";
import { formatKey } from "./shortcuts.ts";
import { defaultsPanel, modes } from "./defaults.ts";
import {
  Msg,
  projectOf,
  studioTarget,
  selected,
  send,
  set,
  type Model,
} from "./model.ts";
import { providerName, label } from "./contracts.ts";

export function dialog(h: H, m: Model) {
  const { icon, button, close, row, input } = ui(h);
  const r = selected(m),
    p = projectOf(m),
    f =
      m.section.endsWith("Studio") &&
      (m.modal === "Workers" || m.modal === "Factory YAML")
        ? studioTarget(m).factory
        : (r?.factory ?? p?.factory),
    scope = r ?? p,
    defaults = m.data.defaults,
    modal = m.modal;
  const primary = (text: string, action: Msg) =>
    button(text, action, undefined, "btn primary", m.busy || !m.online);
  const add = send({ _tag: "Add", path: m.path });
  const matches = m.data.runs.filter(
    (run) =>
      run.title.toLowerCase().includes(m.query.toLowerCase()) ||
      run.entries.some((e) =>
        e.text.toLowerCase().includes(m.query.toLowerCase()),
      ),
  );
  const provider = r?.provider ?? m.provider;
  function body() {
    switch (modal) {
      case "Keyboard shortcuts":
        return keyboard(h, m);
      case "Command palette":
        return palette(h, m);
      case "Add HTML":
        return addHtml(h, m);
      case "Filter threads":
        return h.div(
          h.h4("Show"),
          ["Threads", "Inbox", "Archived"].map((filter) =>
            button(
              filter,
              Msg.Filter({ filter, project: m.projectFilter }),
              filter === m.filter ? "Check" : "Circle",
              "plain filter-option",
            ),
          ),
          h.h4("Project"),
          [{ id: "", name: "All projects" }, ...m.data.projects].map((item) =>
            button(
              item.name,
              Msg.Filter({ filter: m.filter, project: item.id }),
              item.id === m.projectFilter ? "Check" : "Folder",
              "plain filter-option",
            ),
          ),
        );
      case "Run history":
        return h.div(
          input("query", "Filter history", m.query).onMount(focus({})),
          !matches.length && h.p("No matching runs."),
          matches.map((run) =>
            h.button
              .key(run.id)
              .class("history-row")
              .on("click", Msg.Select({ id: run.id }))
              .children(
                h.span
                  .class("truncate")
                  .children(
                    h.strong(run.title),
                    h.small(
                      (m.data.projects.find(
                        (project) => project.id === run.project,
                      )?.name ?? "") +
                        " · " +
                        providerName(run.provider) +
                        " · " +
                        new Date(run.created).toLocaleString(),
                    ),
                  ),
                h.span.class("badge", run.status).children(statusLabel(run)),
              ),
          ),
        );
      case "Search":
        return h.div(
          input("query", "Search threads and messages", m.query).onMount(
            focus({}),
          ),
          h.div
            .class("matches")
            .children(
              matches.length
                ? threadList(h, m, matches)
                : h.p("No matching threads."),
            ),
        );
      case "Add project":
        return h.div(
          h.p(
            "Choose a trusted Git repository or preview a folder containing a factory.",
          ),
          input("path", "~/Projects/my-app", m.path)
            .onMount(focus({}))
            .on("keydown", (e) => (e.key === "Enter" ? add : undefined)),
          h.p
            .class("muted")
            .children(
              "Factory Code looks for factory.yaml in the root, factory/ or .factory/. Opening a project does not start an agent.",
            ),
          h.div
            .class("actions")
            .children(
              window.factoryCodeDesktop &&
                button(
                  "Choose folder",
                  Msg.Native({ id: "", terminal: false }),
                  "Folder",
                ),
              primary("Add project", add),
            ),
        );
      case "Confirm run":
        return h.div(
          row("Project", p.name),
          row(
            "Workspace",
            r ? r.cwd : "New worktree from " + p.branch + " HEAD",
          ),
          row(
            "Workflow",
            (scope.inherited ? "Global · " : "") + (f?.name ?? "Direct thread"),
          ),
          row(
            "CLAUDE.md",
            scope.instructionSource || "None added by Factory Code",
          ),
          row("Provider", providerName(provider)),
          provider === "factory" &&
            f?.workers.map((w) =>
              row(
                w.id,
                providerName(w.provider) + " · " + (w.model || "default"),
              ),
            ),
          h.p(
            "Only continue with a trusted repository. The CLI can read files, edit the worktree and use tools with your account. Your model provider may receive project content and charge for usage.",
          ),
          h.p
            .class("muted")
            .children(
              r
                ? "This thread keeps its original factory and instructions."
                : "The worktree starts at HEAD. Factory files and instructions use the current files on disk.",
            ),
          h.div
            .class("actions")
            .children(
              button("Cancel", Msg.Close()),
              primary("Start run", Msg.Submit()),
            ),
        );
      case "Workers":
        return h.div(
          f?.workers.map((w) =>
            h.div
              .class("worker")
              .children(
                h.div
                  .class("line")
                  .children(
                    icon("Box"),
                    h.strong(label(w.id)),
                    h.small(w.role),
                  ),
                h.p(w.body),
                h.code(
                  providerName(w.provider) + " · " + (w.model || "default"),
                ),
              ),
          ),
        );
      case "Factory YAML":
        return h.div(
          h.code(f?.path ?? ""),
          h.pre.class("source").children(f?.source ?? ""),
        );
      case "Workspace":
        return h.div(
          row("Project", p.path),
          row("Branch", r?.branch ?? p.branch),
          r && row("Worktree", r.cwd),
          r && row("Base", r.base),
          r && row("Run", r.id),
          row(
            "Factory",
            f?.path
              ? (scope.inherited ? "Global · " : "Project · ") + f.path
              : "None",
          ),
          row(
            "CLAUDE.md",
            scope.instructionSource || "None added by Factory Code",
          ),
          button(
            "Global defaults",
            set("modal", "Global defaults"),
            "Settings2",
            "plain",
          ),
          window.factoryCodeDesktop &&
            h.div
              .class("actions")
              .children(
                button(
                  "Open folder",
                  Msg.Native({ id: r?.id ?? p.id, terminal: false }),
                  "Folder",
                ),
                window.factoryCodeDesktop.mac &&
                  button(
                    "Open Terminal",
                    Msg.Native({ id: r?.id ?? p.id, terminal: true }),
                    "Terminal",
                  ),
              ),
          h.p(
            "Worktrees remain on disk. Inspect, commit or discard their changes with Git.",
          ),
          button(
            "Refresh project",
            send({ _tag: "Refresh", id: p.id }),
            "RefreshCw",
            "btn",
          ),
          !p.example &&
            button(
              "Remove project",
              set("modal", "Remove project"),
              "Trash2",
              "btn danger",
            ),
        );
      case "Remove project":
        return h.div(
          h.p(
            "Remove " +
              p.name +
              " and delete its local thread history? Files and worktrees will remain on disk.",
          ),
          primary("Remove project", send({ _tag: "Remove", id: p.id })),
        );
      case "Thread options":
        return (
          r &&
          h.div(
            input("title", "Thread title", m.title).onMount(focus({})),
            h.div
              .class("actions")
              .children(
                button(
                  r.archived ? "Restore" : "Archive",
                  send({ _tag: "Archive", id: r.id, value: !r.archived }),
                  "Archive",
                  "btn",
                  active(r),
                ),
                primary(
                  "Save name",
                  send({ _tag: "Rename", id: r.id, title: m.title }),
                ),
              ),
          )
        );
      case "Global defaults":
        return defaultsPanel(h, m);
      case "Settings":
        return h.div(
          h.button
            .class("defaults-entry")
            .attr("aria-label", "Global defaults")
            .on("click", set("modal", "Global defaults"))
            .children(
              icon("Workflow", 18),
              h.span(
                h.strong("Global defaults"),
                h.small(
                  modes[defaults.mode] +
                    " · CLAUDE.md " +
                    (defaults.enabled ? "on" : "off"),
                ),
              ),
              icon("ChevronRight"),
            ),
          row("Storage", m.data.database),
          row("Connection", m.online ? "Local · connected" : "Disconnected"),
          h.h4("Agent availability"),
          ["codex", "claude-code"].map((s) =>
            row(
              providerName(s),
              m.data.providers.includes(s) ? "CLI detected" : "Not installed",
            ),
          ),
          h.p(
            "Agents use your existing CLI login. Restart Factory Code after installing a provider.",
          ),
          h.h4("Shortcuts"),
          h.button
            .class("defaults-entry")
            .attr("aria-label", "Keyboard shortcuts")
            .on("click", set("modal", "Keyboard shortcuts"))
            .children(
              icon("SlidersHorizontal"),
              h.strong("Keyboard shortcuts"),
              h.kbd(formatKey(m.keys.keys)),
            ),
          row("Command palette", formatKey(m.keys.palette)),
        );
      default:
        return h.p("");
    }
  }
  return h.div.class("backdrop").children(
    h.button
      .class("dismiss")
      .attr("aria-label", "Dismiss")
      .on("click", Msg.Close()),
    h.div
      .class(
        "dialog",
        ["Global defaults", "Command palette", "Add HTML"].includes(modal) &&
          "global-dialog",
      )
      .attr("role", "dialog")
      .attrs({ "aria-modal": "true", "aria-label": modal })
      .children(
        h.div.class("apart").children(h.h3(modal), close()),
        h.div
          .class("scroll dialog-body")
          .children(
            body(),
            m.error && !m.recording && h.p.class("error").children(m.error),
          ),
      ),
  );
}
