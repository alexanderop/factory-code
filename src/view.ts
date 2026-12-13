import { preview } from "./extras.ts";
import { visibleRuns, formatKey } from "./shortcuts.ts";
import { studio } from "./studio.ts";
import {
  Msg,
  set,
  selected,
  projectOf,
  studioTarget,
  send,
  diffFiles,
  type Model,
} from "./model.ts";
import {
  type Run,
  Provider,
  providerName,
  promptExample,
  label,
} from "./contracts.ts";
import {
  type H,
  ui,
  focus,
  stageIcon,
  threadList,
  follow,
  statusLabel,
  projectMark,
} from "./ui.ts";
import { pipeline } from "./blueprint.ts";
import { dialog } from "./dialog.ts";

const clock = (time: number) =>
  new Date(time).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
function sidebar(h: H, m: Model) {
  const { icon, button } = ui(h);
  const p = projectOf(m);
  const runs = visibleRuns(m);
  const waiting = m.data.runs.filter((r) => r.status === "waiting").length;
  const filter = m.data.projects.find((p) => p.id === m.projectFilter);
  const filtered = m.filter !== "Threads" || !!filter;
  return h.aside
    .class("sidebar")
    .attr("inert", m.modal ? "" : undefined)
    .children(
      h.div
        .class("brand")
        .children(
          button(
            "Hide sidebar",
            Msg.Toggle({ key: "side" }),
            "PanelLeft",
            "icon-only",
          ),
          h.img.attrs({ src: "/mark.svg", alt: "" }),
          h.span(h.strong("Factory"), " Code"),
        ),
      h.div.class("tools").children(
        button("Search", set("modal", "Search"), "Search", "plain rail-search"),
        h.button
          .class("key-hint")
          .attrs({ "aria-label": "Command palette", title: "Command palette" })
          .on("click", Msg.Shortcut({ command: "palette" }))
          .children(h.kbd(formatKey(m.keys.palette))),
        button(
          "Filter threads",
          set("modal", "Filter threads"),
          "SlidersHorizontal",
          "icon-only" + (filtered ? " selected" : ""),
        ),
        button(
          "Add project",
          set("modal", "Add project"),
          "FolderPlus",
          "icon-only",
        ),
        button(
          "New thread",
          Msg.New({ id: filter?.id ?? p.id }),
          "SquarePen",
          "icon-only",
        ),
      ),
      filtered &&
        h.div
          .class("filter-row apart")
          .children(
            h.span
              .class("truncate")
              .children(
                [filter?.name, m.filter !== "Threads" ? m.filter : ""]
                  .filter(Boolean)
                  .join(" · "),
              ),
            button(
              "Clear filters",
              Msg.Filter({ project: "", filter: "Threads" }),
              "X",
              "icon-only",
            ),
          ),
      h.div
        .class("groups scroll")
        .children(
          threadList(h, m, runs),
          !runs.length &&
            h.div
              .class("empty-rail")
              .children(
                h.small(filtered ? "No matching threads" : "No threads yet"),
                button(
                  "Start a thread",
                  Msg.New({ id: filter?.id ?? p.id }),
                  "Plus",
                  "plain",
                ),
              ),
        ),
      h.div.class("side-bottom").children(
        h.button
          .class("archive-toggle")
          .on(
            "click",
            Msg.Filter({
              project: m.projectFilter,
              filter: m.filter === "Archived" ? "Threads" : "Archived",
            }),
          )
          .children(
            m.filter === "Archived" ? "Active threads" : "Archived",
            h.span(
              String(
                m.data.runs.filter((r) =>
                  m.filter === "Archived" ? !r.archived : r.archived,
                ).length,
              ),
            ),
            icon("ChevronRight", 13),
          ),
        h.div.class("line").children(
          button(
            "Settings",
            set("modal", "Settings"),
            "Settings2",
            "icon-only",
          ),
          button(
            "Run history",
            set("modal", "Run history"),
            "History",
            "icon-only",
          ),
          h.button
            .class("plain inbox", m.filter === "Inbox" && "highlight")
            .attr("aria-label", "Inbox")
            .attr("title", "Waiting for approval")
            .on(
              "click",
              Msg.Filter({
                project: "",
                filter: m.filter === "Inbox" ? "Threads" : "Inbox",
              }),
            )
            .children(icon("Inbox", 15), waiting > 0 && String(waiting)),
          h.span
            .class("connection line")
            .children(
              h.i.class("tiny-dot", m.online && "online"),
              m.online ? "Local" : "Offline",
            ),
        ),
      ),
    );
}
function transcript(h: H, m: Model, r: Run) {
  const { icon, button } = ui(h);
  const files = diffFiles(r);
  const lastResult = r.entries.findLastIndex((e) => e.kind === "result");
  const lastGate = r.entries.findLastIndex((e) => e.kind === "gate");
  const events = r.entries.map((e, i) => {
    if (e.card) return preview(h, m, r, i, e.card);
    if (e.kind === "request")
      return h.div
        .key(String(i))
        .class("request")
        .children(h.div.class("bubble").children(e.text));
    const s = r.factory.steps.find((s) => s.id === e.stage);
    if (
      e.kind === "running" &&
      (r.entries.slice(i + 1).some((l) => l.kind !== "log") ||
        r.status !== "running")
    )
      return false;
    if (e.kind === "gate" && i === lastGate && r.status === "waiting")
      return false;
    if (e.kind === "result" || e.kind === "running") {
      const [summary, ...rest] = e.text.split("\n");
      return h.article
        .key(String(i))
        .class("report", e.stage)
        .children(
          h.div.class("content").children(
            h.div
              .class("report-title line")
              .children(
                icon(stageIcon(e.stage), 14),
                h.strong(label(s?.worker ?? "Agent")),
                h.span.class("tag").children(s?.label ?? ""),
                h.time(clock(e.time)),
              ),
            e.kind === "running"
              ? h.p.class("line").children(icon("LoaderCircle"), "Working…")
              : h.div(
                  h.p(summary),
                  rest.length > 0 &&
                    h.pre.class("report-text").children(rest.join("\n").trim()),
                ),
            i === lastResult &&
              files.length > 0 &&
              h.button
                .class("patch-link")
                .attr("aria-label", "Open diff")
                .on("click", set("section", "Changes"))
                .children(
                  h.span
                    .class("apart")
                    .children(
                      h.span
                        .class("line")
                        .children(
                          h.strong(
                            files.length +
                              (files.length === 1
                                ? " changed file"
                                : " changed files"),
                          ),
                          h.span
                            .class("green")
                            .children(
                              "+" + files.reduce((n, f) => n + f.added, 0),
                            ),
                          h.span
                            .class("red")
                            .children(
                              "−" + files.reduce((n, f) => n + f.removed, 0),
                            ),
                        ),
                      h.span
                        .class("line")
                        .children(icon("FileDiff", 14), "Open diff"),
                    ),
                  files
                    .slice(0, 3)
                    .map((file) =>
                      h.span
                        .class("file-line")
                        .children(
                          icon("FileCode2", 14),
                          h.span.class("truncate").children(file.file),
                          h.span.class("green").children("+" + file.added),
                          h.span.class("red").children("−" + file.removed),
                        ),
                    ),
                ),
          ),
        );
    }
    return h.div
      .key(String(i))
      .class("event", e.kind === "error" && "error")
      .children(
        icon(
          e.kind === "error"
            ? "CircleAlert"
            : e.kind === "answer"
              ? "UserRound"
              : e.kind === "log"
                ? "Terminal"
                : "GitBranch",
          14,
        ),
        h.span(e.text),
      );
  });
  return h.div
    .class("feed scroll")
    .onMount(follow({ entries: r.entries.length }))
    .key(r.id)
    .children(
      h.div.class("stream").children(
        events,
        r.status === "completed" &&
          h.div
            .class("endline line")
            .children(icon("CircleCheck", 15), "Run completed"),
        r.status === "waiting" &&
          h.div.class("approval").children(
            h.div
              .class("line approval-title")
              .children(icon("Pause", 15), "Approval required"),
            h.h3(r.entries[lastGate]?.text ?? "Continue?"),
            h.p(
              r.provider === "example"
                ? "Run the three local tests in this worktree."
                : (r.factory.steps.find((s) => s.id === r.stage)?.gate
                    ?.answers ?? ""),
            ),
            h.div.class("actions").children(
              button(
                "Approve & continue",
                send({
                  _tag: "Answer",
                  id: r.id,
                  approve: true,
                  note: m.note,
                  version: r.updated,
                }),
                "Check",
                "btn primary",
                m.busy || !m.online,
              ),
              button(
                "Reject",
                send({
                  _tag: "Answer",
                  id: r.id,
                  approve: false,
                  note: m.note,
                  version: r.updated,
                }),
                "X",
                "btn",
                m.busy || !m.online,
              ),
            ),
          ),
      ),
    );
}
function changes(h: H, r: Run) {
  const { icon } = ui(h);
  const files = diffFiles(r);
  return h.div.class("scroll diff").children(
    h.div.class("stream").children(
      h.div.class("line").children(icon("GitBranch"), h.code(r.branch)),
      !files.length && h.p("No recorded changes yet."),
      files.map((f) =>
        h.div
          .class("patch")
          .children(
            h.div
              .class("line")
              .children(
                icon("FileCode2"),
                h.code(f.file),
                h.span.class("green").children("+" + f.added),
                h.span.class("red").children("−" + f.removed),
              ),
            h.pre(
              f.body.map((l) =>
                h.div
                  .class(
                    l.startsWith("+")
                      ? "plus"
                      : l.startsWith("-")
                        ? "minus"
                        : l.startsWith("@@")
                          ? "chunk"
                          : "context",
                  )
                  .children(l || " "),
              ),
            ),
          ),
      ),
    ),
  );
}
function draft(h: H, m: Model) {
  const p = projectOf(m);
  const { button, icon } = ui(h);
  return h.div.class("welcome scroll").children(
    h.div.class("welcome-body").children(
      h.img.attrs({ src: "/mark.svg", alt: "" }),
      h.h2("What should we work on?"),
      h.p
        .class("muted")
        .children(
          p.factory
            ? "New runs follow the " +
                p.factory.name +
                (p.inherited ? " global blueprint." : " blueprint.")
            : "This repository opens in direct agent mode.",
        ),
      p.instructionSource &&
        button(
          p.instructionSource + " CLAUDE.md",
          set("modal", "Workspace"),
          "FileCode2",
          "plain",
        ),
      h.div.class("choices").children(
        m.data.projects.map((project) =>
          button(
            project.name,
            Msg.New({ id: project.id }),
            "FolderGit2",
            "btn" + (project.id === p.id ? " picked" : ""),
          ),
        ),
        button("Add project", set("modal", "Add project"), "Plus", "btn"),
      ),
      (p.problem || p.factory?.warning) &&
        h.div
          .class("problem")
          .children(
            icon("CircleAlert"),
            h.p([p.problem, p.factory?.warning].filter(Boolean).join(" ")),
            button(
              "Refresh",
              send({ _tag: "Refresh", id: p.id }),
              "RefreshCw",
              "btn",
            ),
          ),
      p.example &&
        h.button
          .class("example")
          .disabled(m.busy)
          .on(
            "click",
            send({
              _tag: "Start",
              provider: "example",
              project: p.id,
              prompt: promptExample,
              model: "",
              revision: p.revision,
              from: "",
            }),
          )
          .children(
            icon("Play", 17),
            h.div(
              h.strong("Run the offline example"),
              h.small("Fix duplicate todos · No model credits"),
            ),
            icon("ArrowUpRight", 15),
          ),
    ),
  );
}
function composer(h: H, m: Model, r: Run | undefined) {
  const { button, icon, input } = ui(h);
  const p = projectOf(m);
  const waiting = r?.status === "waiting",
    running = r?.status === "running";
  const locked = r?.provider === "example" && !waiting && !running;
  const provider = r?.provider ?? m.provider;
  const blocked = !r && (!!p.problem || !!p.factory?.warning);
  const workflow = r?.factory ?? p.factory;
  if (locked)
    return h.div
      .class("bottom")
      .children(
        h.div
          .class("stream")
          .children(
            h.div
              .class("demo-end apart")
              .children(
                h.span("Local demo · " + statusLabel(r)),
                button("New thread", Msg.New({ id: p.id }), "Plus", "btn"),
              ),
          ),
      );
  return h.div.class("bottom").children(
    h.div.class("stream").children(
      h.div.class("composer").children(
        h.textarea
          .key(r?.id ?? "new")
          .onMount(focus({}))
          .attrs({
            rows: "2",
            placeholder: waiting
              ? "Add a note to your decision…"
              : running
                ? "Agent is working…"
                : r
                  ? "Send a follow-up…"
                  : "Describe a task…",
            "aria-label": waiting ? "Approval note" : "Message",
          })
          .disabled(running || blocked)
          .value(waiting ? m.note : m.draft)
          .on("input", (e) => set(waiting ? "note" : "draft", e.value))
          .on(
            "keydown",
            (e) =>
              e.key === "Enter" && !e.shift && !e.composing && !waiting
                ? Msg.Submit()
                : undefined,
            { preventDefault: true },
          ),
        h.div.class("toolbar").children(
          workflow?.path &&
            button(
              workflow.name,
              set("section", "Blueprint"),
              "Workflow",
              "plain factory-link",
            ),
          h.span.class("tool-spacer"),
          icon(provider === "example" ? "Box" : "Terminal", 15),
          r
            ? h.span(providerName(provider))
            : h.select
                .attr("aria-label", "Provider")
                .value(m.provider)
                .on("change", (e) =>
                  Msg.Provider({
                    provider: Provider.make(e.value as Provider),
                  }),
                )
                .children(
                  (p.factory
                    ? ["factory", "codex", "claude-code"]
                    : ["codex", "claude-code"]
                  ).map((name) =>
                    h.option
                      .attr("value", name)
                      .selected(m.provider === name)
                      .children(providerName(name)),
                  ),
                ),
          !r &&
            provider !== "factory" &&
            input("model", "Default model", m.model),

          running && r
            ? button(
                "Stop",
                send({ _tag: "Stop", id: r.id }),
                "Square",
                "btn stop",
              )
            : waiting
              ? h.small.class("note-hint").children("Optional")
              : button(
                  "Send request",
                  Msg.Submit(),
                  "ArrowUp",
                  "icon-only send",
                  blocked || !m.online || m.busy || !m.draft.trim(),
                ),
        ),
      ),
      h.div
        .class("under")
        .children(
          button(
            r?.branch ?? p.branch,
            set("modal", "Workspace"),
            "GitBranch",
            "plain",
          ),
          h.span
            .class("line")
            .children(
              icon("Monitor", 13),
              r ? "Local worktree" : "New worktree",
            ),
        ),
    ),
  );
}
export function view(h: H, m: Model) {
  const { icon, button } = ui(h);
  if (!m.loaded)
    return h.div
      .class("splash")
      .children(
        icon("LoaderCircle", 21),
        m.online ? "Loading…" : "Connecting to Factory Code…",
      );
  const r = selected(m),
    p = projectOf(m),
    f = r?.factory ?? p?.factory;
  const full = m.section === "Blueprint" && !!f;
  const target = studioTarget(m);
  const editing =
    (m.section === "Studio" || m.section === "Global Studio") &&
    !!target.factory;
  const show = m.panel && !!f?.path && !full && !editing;
  const count = r ? diffFiles(r).length : 0;
  return h.div.class("shell", m.side && "with-side").children(
    m.side && sidebar(h, m),
    h.main
      .class("main")
      .attr("inert", m.modal ? "" : undefined)
      .children(
        h.header
          .class("topbar")
          .children(
            !m.side &&
              button(
                "Show sidebar",
                Msg.Toggle({ key: "side" }),
                "PanelLeft",
                "icon-only",
              ),
            h.button
              .class("plain project-name")
              .attr("aria-label", p.name)
              .on("click", set("modal", "Workspace"))
              .children(
                projectMark(h, p.name),
                h.span.class("truncate").children(p.name),
              ),
            h.span.class("slash").children("/"),
            h.strong
              .class("truncate")
              .children(
                editing
                  ? target.id === "global"
                    ? "Global Factory Studio"
                    : "Factory Studio"
                  : full
                    ? "Blueprint"
                    : m.section === "Changes"
                      ? "Changes"
                      : (r?.title ?? "New thread"),
              ),
            h.div
              .class("right")
              .children(
                m.section !== "Activity" &&
                  button(
                    "Activity",
                    set("section", "Activity"),
                    "MessageSquare",
                    "plain back-link",
                  ),
                editing &&
                  target.id === "global" &&
                  button(
                    "Global defaults",
                    set("modal", "Global defaults"),
                    "Settings2",
                    "plain",
                  ),
                !editing &&
                  r &&
                  button(
                    "Changes" + (count ? " (" + count + ")" : ""),
                    set("section", "Changes"),
                    "FileDiff",
                    "icon-only" + (m.section === "Changes" ? " selected" : ""),
                  ),
                !editing &&
                  f?.path &&
                  button(
                    "Blueprint",
                    set("section", "Blueprint"),
                    "Workflow",
                    "icon-only" + (full ? " selected" : ""),
                  ),
                (editing || f?.path) &&
                  button(
                    "Workers",
                    set("modal", "Workers"),
                    "Users",
                    "icon-only",
                  ),
                p.factory &&
                  !editing &&
                  button(
                    p.inherited ? "Edit global factory" : "Edit factory",
                    Msg.Edit(),
                    "Pencil",
                    "icon-only",
                  ),
                window.factoryCodeDesktop?.mac &&
                  button(
                    "Open Terminal",
                    Msg.Native({ id: r?.id ?? p.id, terminal: true }),
                    "Terminal",
                    "icon-only",
                  ),
                r &&
                  !editing &&
                  button(
                    "Add HTML",
                    set("modal", "Add HTML"),
                    "CodeXml",
                    "icon-only",
                  ),
                r &&
                  button(
                    "Thread options",
                    set("modal", "Thread options"),
                    "MoreHorizontal",
                    "icon-only",
                  ),
                !editing &&
                  f?.path &&
                  button(
                    "Toggle factory panel",
                    Msg.Toggle({ key: "panel" }),
                    "PanelRight",
                    "icon-only" + (show ? " selected" : ""),
                    !!full || editing,
                  ),
              ),
          ),
        h.div.class("body").children(
          h.section
            .class("center")
            .children(
              !m.online &&
                h.div
                  .class("error")
                  .children("Server disconnected. Reconnecting…"),
              m.error &&
                !m.modal &&
                h.div
                  .class("error apart")
                  .children(
                    m.error,
                    button("Dismiss error", set("error", ""), "X", "icon-only"),
                  ),
              editing
                ? studio(h, m, target)
                : full
                  ? pipeline(h, m, f, r, true)
                  : m.section === "Changes" && r
                    ? changes(h, r)
                    : r
                      ? transcript(h, m, r)
                      : draft(h, m),
              m.section === "Activity" && composer(h, m, r),
            ),
          show &&
            h.div.class("right-panel scroll").children(
              h.div.class("side-card").children(
                h.button
                  .class("rail-row")
                  .on("click", set("modal", "Workspace"))
                  .children(
                    icon("Monitor", 16),
                    "Local workspace",
                    icon("Folder", 15),
                  ),
                h.button
                  .class("rail-row")
                  .on("click", set("modal", "Workspace"))
                  .children(
                    icon("GitBranch", 15),
                    h.span.class("truncate").children(r?.branch ?? p.branch),
                    icon("ChevronDown", 14),
                  ),
                r &&
                  h.button
                    .class("rail-row")
                    .on("click", set("section", "Changes"))
                    .children(
                      icon("FileDiff", 15),
                      h.span("Changed files"),
                      h.span(String(count)),
                    ),
              ),
              pipeline(h, m, f, r),
            ),
        ),
      ),
    m.modal && dialog(h, m),
  );
}
