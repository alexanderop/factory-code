import { ThreadList } from "../features/threads/ThreadList.ts";
import { Select } from "../components/Select.ts";
import {
  Button,
  Icon,
  NavigationItem,
  Property,
  Actions,
} from "../components/controls.ts";
import {
  TextInput,
  CloseButton,
  type H,
  focus,
  active,
  statusLabel,
} from "./ui.ts";
import { addHtml } from "../features/threads/preview.ts";
import { keyboard, palette } from "../features/shortcuts/view.ts";
import { formatKey } from "../features/shortcuts/shortcuts.ts";
import { defaultsPanel, modes } from "../features/settings/defaults.ts";
import {
  Msg,
  projectOf,
  studioTarget,
  selected,
  send,
  set,
  type Model,
} from "./model.ts";
import { environments } from "../features/environments/view.ts";
import { usesDirect } from "./model.ts";
import { cloudConfirmation } from "../features/cloud/view.ts";
import { Action, providerName, label } from "../../shared/contracts.ts";

export function dialog(h: H, m: Model) {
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
    Button(h, {
      label: text,
      onClick: action,
      variant: "primary",
      disabled: m.busy || !m.online,
    });

  const add = send(Action.cases.Add.make({ path: m.path }));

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
            Select(h, {
              key: "design-target",
              props: {
                label: "Factory target",
                value: m.scope,
                options: [
                  { value: "project", label: "Project · " + p.name },
                  { value: "global", label: "Global factory" },
                ],
              },
              onEmit: { Changed: ({ value }) => set("scope", value) },
            }),
          ),
          Property(
            h,
            target ? "Update" : "Create",
            target?.path ?? "factory/factory.yaml",
          ),
          h.label.class("field").children(
            "Agent",
            Select(h, {
              key: "design-agent",
              props: {
                label: "Design agent",
                value: m.designer,
                options: ["codex", "claude-code"].map((value) => ({
                  value,
                  label: providerName(value),
                  disabled: !m.data.providers.includes(value),
                })),
              },
              onEmit: { Changed: ({ value }) => set("designer", value) },
            }),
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
          Actions(h).children(
            Button(h, { label: "Cancel", onClick: Msg.Close() }),
            Button(h, {
              label: "Start design",
              onClick: send(
                Action.cases.Start.make({
                  project: p.id,
                  design: global ? "global" : "project",
                  prompt: m.idea,
                  provider:
                    m.designer === "claude-code" ? "claude-code" : "codex",
                  revision: p.revision,
                  from: "",
                  model: "",
                }),
              ),
              icon: "ArrowUp",
              variant: "primary",
              disabled: blocked,
            }),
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
            Button(h, {
              label: filter,
              onClick: Msg.Filter({ filter, project: m.projectFilter }),
              icon: filter === m.filter ? "Check" : "Circle",
              variant: "plain",
              className: "filter-option",
            }),
          ),
          h.h4("Project"),
          [{ id: "", name: "All projects" }, ...m.data.projects].map((item) =>
            Button(h, {
              label: item.name,
              onClick: Msg.Filter({ filter: m.filter, project: item.id }),
              icon: item.id === m.projectFilter ? "Check" : "Folder",
              variant: "plain",
              className: "filter-option",
            }),
          ),
        );
      case "Run history":
        return h.div(
          TextInput(h, "query", "Filter history", m.query).onMount(focus({})),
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
          TextInput(h, "query", "Search threads and messages", m.query).onMount(
            focus({}),
          ),
          h.div
            .class("matches")
            .children(
              matches.length
                ? ThreadList(h, m, matches, "search")
                : h.p("No matching threads."),
            ),
        );
      case "Add project":
        return h.div(
          h.p(
            "Choose a trusted Git repository or preview a folder containing a factory.",
          ),
          TextInput(h, "path", "~/Projects/my-app", m.path)
            .onMount(focus({}))
            .on("keydown", (e) => (e.key === "Enter" ? add : undefined)),
          h.p
            .class("muted")
            .children(
              "Factory Code looks for factory.yaml in the root, factory/ or .factory/. Opening a project does not start an agent.",
            ),
          Actions(h).children(
            m.desktop &&
              Button(h, {
                label: "Choose folder",
                onClick: Msg.Native({ id: "", terminal: false }),
                icon: "Folder",
              }),
            primary("Add project", add),
          ),
        );
      case "Confirm GitHub Actions":
        return m.cloudPlan && cloudConfirmation(h, m, m.cloudPlan);
      case "Confirm run":
        return h.div(
          Property(h, "Project", p.name),
          Property(
            h,
            "Workspace",
            r ? r.cwd : "New worktree from " + p.branch + " HEAD",
          ),
          Property(
            h,
            "Workflow",
            usesDirect(m)
              ? "Direct agent · No factory stages or gates"
              : r?.design
                ? "Design · " + r.design + " factory"
                : (scope.inherited ? "Global · " : "") +
                  (f?.name ?? "Direct thread"),
          ),
          Property(
            h,
            "CLAUDE.md",
            scope.instructionSource || "None added by Factory Code",
          ),
          Property(h, "Provider", providerName(provider)),
          usesDirect(m) &&
            p.factory &&
            h.p(
              "This runs outside the factory. Its network policy, secrets, playbooks and approval gates will not apply.",
            ),
          provider === "factory" &&
            f?.workers.map((w) =>
              Property(
                h,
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
          Actions(h).children(
            Button(h, { label: "Cancel", onClick: Msg.Close() }),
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
                    Icon(h, "Box"),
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
          Property(h, "Project", p.path),
          Property(h, "Branch", r?.branch ?? p.branch),
          r?.remote &&
            Property(
              h,
              "Remote runner",
              r.remote.name + " · " + r.remote.project,
            ),
          r?.cloud && Property(h, "GitHub Actions", r.cloud.repo),
          r && !r.cloud && !r.remote && Property(h, "Worktree", r.cwd),
          r && !r.cloud && !r.remote && Property(h, "Base", r.base),
          r && Property(h, "Run", r.id),
          Property(
            h,
            "Factory",
            f?.path
              ? (scope.inherited ? "Global · " : "Project · ") + f.path
              : "None",
          ),
          Property(
            h,
            "CLAUDE.md",
            scope.instructionSource || "None added by Factory Code",
          ),
          Button(h, {
            label: "Project factory",
            onClick: Msg.EditLocal(),
            icon: "Workflow",
            variant: "plain",
          }),
          Button(h, {
            label: "Global defaults",
            onClick: set("modal", "Global defaults"),
            icon: "Settings2",
            variant: "plain",
          }),
          m.desktop &&
            Actions(h).children(
              Button(h, {
                label: "Open folder",
                onClick: Msg.Native({
                  id: r?.cloud || r?.remote ? p.id : (r?.id ?? p.id),
                  terminal: false,
                }),
                icon: "Folder",
              }),
              m.mac &&
                Button(h, {
                  label: "Open Terminal",
                  onClick: Msg.Native({
                    id: r?.cloud || r?.remote ? p.id : (r?.id ?? p.id),
                    terminal: true,
                  }),
                  icon: "Terminal",
                }),
            ),
          h.p(
            r?.remote
              ? "Files are on the runner. Folder controls open your local project."
              : r?.cloud
                ? "This run uses the repository on GitHub. Folder controls open your local project."
                : "Worktrees remain on disk. Inspect, commit or discard their changes with Git.",
          ),
          Button(h, {
            label: "Refresh project",
            onClick: send(Action.cases.Refresh.make({ id: p.id })),
            icon: "RefreshCw",
          }),
          !p.example &&
            Button(h, {
              label: "Remove project",
              onClick: set("modal", "Remove project"),
              icon: "Trash2",
              className: "danger",
            }),
        );
      case "Remove project":
        return h.div(
          h.p(
            "Remove " +
              p.name +
              " and delete its local thread history? Files and worktrees will remain on disk.",
          ),
          primary(
            "Remove project",
            send(Action.cases.Remove.make({ id: p.id })),
          ),
        );
      case "Thread options":
        return (
          r &&
          h.div(
            TextInput(h, "title", "Thread title", m.title).onMount(focus({})),
            Actions(h).children(
              Button(h, {
                label: r.archived ? "Restore" : "Archive",
                onClick: send(
                  Action.cases.Archive.make({
                    id: r.id,
                    value: !r.archived,
                  }),
                ),
                icon: "Archive",
                disabled: active(r),
              }),
              primary(
                "Save name",
                send(Action.cases.Rename.make({ id: r.id, title: m.title })),
              ),
            ),
          )
        );
      case "Global defaults":
        return defaultsPanel(h, m);
      case "Settings":
        return h.div(
          NavigationItem(h, {
            label: "Global defaults",
            icon: "Workflow",
            onClick: set("modal", "Global defaults"),
            detail:
              modes[defaults.mode] +
              " · CLAUDE.md " +
              (defaults.enabled ? "on" : "off"),
          }),
          NavigationItem(h, {
            label: "Environments",
            icon: "Server",
            onClick: set("modal", "Environments"),
            detail:
              "Local · " + m.data.environments.length + " custom connections",
          }),
          Property(h, "Storage", m.data.database),
          Property(
            h,
            "Connection",
            m.online ? "Local · connected" : "Disconnected",
          ),
          h.h4("Agent availability"),
          ["codex", "claude-code"].map((s) =>
            Property(
              h,
              providerName(s),
              m.data.providers.includes(s) ? "CLI detected" : "Not installed",
            ),
          ),
          h.p(
            "Agents use your existing CLI login. Restart Factory Code after installing a provider.",
          ),
          h.h4("Shortcuts"),
          NavigationItem(h, {
            label: "Keyboard shortcuts",
            icon: "SlidersHorizontal",
            onClick: set("modal", "Keyboard shortcuts"),
            shortcut: formatKey(m.mac, m.keys.keys),
          }),
          Property(h, "Command palette", formatKey(m.mac, m.keys.palette)),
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
        h.div.class("apart").children(h.h3(modal), CloseButton(h)),
        h.div
          .class("scroll dialog-body")
          .children(
            body(),
            m.error && !m.recording && h.p.class("error").children(m.error),
          ),
      ),
  );
}
