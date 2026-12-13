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
import { environments } from "./environments.ts";
import { usesDirect } from "./model.ts";
import { cloudConfirmation } from "./cloud.ts";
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
      case "Run on":
      case "Environments":
      case "Add environment":
      case "Manage environment":
      case "Disconnect environment":
      case "Confirm remote run":
      case "GitHub setup":
        return environments(h, m);
      case "Design with agent": {
        const global = m.scope === "global";
        const target = global
          ? defaults.factory
          : p.inherited
            ? p.localFactory
            : p.factory;
        const blocked =
          !m.online ||
          m.busy ||
          !m.idea.trim() ||
          !m.data.providers.includes(m.designer) ||
          !!p.problem;
        return h.div.class("designer").children(
          h.label.class("field").children(
            "Target",
            h.select
              .attr("aria-label", "Factory target")
              .value(m.scope)
              .on("change", (e) => set("scope", e.value))
              .children(
                h.option
                  .attr("value", "project")
                  .selected(!global)
                  .children("Project · " + p.name),
                h.option
                  .attr("value", "global")
                  .selected(global)
                  .children("Global factory"),
              ),
          ),
          row(
            target ? "Update" : "Create",
            target?.path ?? "factory/factory.yaml",
          ),
          h.label.class("field").children(
            "Agent",
            h.select
              .attr("aria-label", "Design agent")
              .value(m.designer)
              .on("change", (e) => set("designer", e.value))
              .children(
                ["codex", "claude-code"].map((v) =>
                  h.option
                    .attr("value", v)
                    .selected(v === m.designer)
                    .disabled(!m.data.providers.includes(v))
                    .children(providerName(v)),
                ),
              ),
          ),
          h.label.class("field").children(
            "What should the factory do?",
            h.textarea
              .attrs({
                rows: "4",
                "aria-label": "Factory brief",
                placeholder:
                  "Plan the fix, ask for my approval, implement it and run regression tests.",
              })
              .onMount(focus({}))
              .value(m.idea)
              .on("input", (e) => set("idea", e.value)),
          ),
          h.p(
            global
              ? "Only save a global change if it should apply to every project using this factory."
              : "New factories include the starter workers. You can edit the proposal before saving.",
          ),
          h.p
            .class("muted")
            .children(
              "Starts a separate design thread in a new worktree for " +
                p.name +
                ". The agent sees the saved definition and instructions. Your provider may charge for usage. No stages run and the proposal stays unsaved until you review it.",
            ),
          !m.data.providers.length &&
            h.p
              .class("error")
              .children(
                "Install Codex or Claude Code to design with an agent.",
              ),
          p.problem && h.p.class("error").children(p.problem),
          h.div.class("actions").children(
            button("Cancel", Msg.Close()),
            button(
              "Start design",
              send({
                _tag: "Start",
                project: p.id,
                design: global ? "global" : "project",
                prompt: m.idea,
                provider:
                  m.designer === "claude-code" ? "claude-code" : "codex",
                revision: p.revision,
                from: "",
                model: "",
              }),
              "ArrowUp",
              "btn primary",
              blocked,
            ),
          ),
        );
      }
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
                        (run.cloud
                          ? "GitHub Actions"
                          : (run.remote?.name ?? providerName(run.provider))) +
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
      case "Confirm GitHub Actions":
        return m.cloudPlan && cloudConfirmation(h, m, m.cloudPlan);
      case "Confirm run":
        return h.div(
          row("Project", p.name),
          row(
            "Workspace",
            r ? r.cwd : "New worktree from " + p.branch + " HEAD",
          ),
          row(
            "Workflow",
            usesDirect(m)
              ? "Direct agent · No factory stages or gates"
              : r?.design
                ? "Design · " + r.design + " factory"
                : (scope.inherited ? "Global · " : "") +
                  (f?.name ?? "Direct thread"),
          ),
          row(
            "CLAUDE.md",
            scope.instructionSource || "None added by Factory Code",
          ),
          row("Provider", providerName(provider)),
          usesDirect(m) &&
            p.factory &&
            h.p(
              "This runs outside the factory. Its network policy, secrets, playbooks and approval gates will not apply.",
            ),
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
          r?.remote &&
            row("Remote runner", r.remote.name + " · " + r.remote.project),
          r?.cloud && row("GitHub Actions", r.cloud.repo),
          r && !r.cloud && !r.remote && row("Worktree", r.cwd),
          r && !r.cloud && !r.remote && row("Base", r.base),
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
          button("Project factory", Msg.EditLocal(), "Workflow", "plain"),
          button(
            "Global defaults",
            set("modal", "Global defaults"),
            "Settings2",
            "plain",
          ),
          window.factoryCodeDesktop &&
            h.div.class("actions").children(
              button(
                "Open folder",
                Msg.Native({
                  id: r?.cloud || r?.remote ? p.id : (r?.id ?? p.id),
                  terminal: false,
                }),
                "Folder",
              ),
              window.factoryCodeDesktop.mac &&
                button(
                  "Open Terminal",
                  Msg.Native({
                    id: r?.cloud || r?.remote ? p.id : (r?.id ?? p.id),
                    terminal: true,
                  }),
                  "Terminal",
                ),
            ),
          h.p(
            r?.remote
              ? "Files are on the runner. Folder controls open your local project."
              : r?.cloud
                ? "This run uses the repository on GitHub. Folder controls open your local project."
                : "Worktrees remain on disk. Inspect, commit or discard their changes with Git.",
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
          h.button
            .class("defaults-entry")
            .attr("aria-label", "Environments")
            .on("click", set("modal", "Environments"))
            .children(
              icon("Server", 18),
              h.span(
                h.strong("Environments"),
                h.small(
                  "Local · " +
                    m.data.environments.length +
                    " custom connections",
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
