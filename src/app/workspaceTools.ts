import { scratchId } from "../../shared/contracts.ts";
import { Button, Icon, type IconName } from "../components/controls.ts";
import { fileTotals } from "../components/Patch.ts";
import { projectRows } from "../features/actions/view.ts";
import { sidebarWidth } from "../features/threads/width.ts";
import { canOpenPulls, openPulls } from "../features/pulls/view.ts";
import type { diffFiles } from "../features/threads/diff.ts";
import {
  Msg,
  projectOf,
  selected,
  set,
  usesDirect,
  type Model,
} from "./model.ts";
import type { H } from "./ui.ts";

function serverRows(h: H, m: Model, id: string) {
  const list = m.workspaceServers?.id === id ? m.workspaceServers : null;

  return h.div.class("workspace-section workspace-servers").children(
    h.div.class("line apart").children(
      h.small("Servers"),
      Button(h, {
        label: "Refresh workspace servers",
        variant: "icon",
        icon: "RefreshCw",
        disabled: m.scanning || !m.online,
        onClick: Msg.Servers({ id, slot: null, stop: null }),
      }),
    ),
    !list?.items.length &&
      h.small
        .class("server-empty")
        .children(
          list?.error || (list ? "No running servers" : "Checking ports…"),
        ),
    list?.items.map((s) =>
      h.div
        .class("line")
        .key(s.identity + "/" + s.pid + "/" + s.port)
        .children(
          h.button
            .class("rail-row")
            .attr("title", "Preview " + s.url)
            .disabled(!m.online)
            .on("click", Msg.ShellVisit({ id, url: s.url }))
            .children(
              Icon(h, "Globe"),
              h.span
                .class("server-info")
                .children(
                  h.span("localhost:" + s.port),
                  h.small.class("truncate").children(s.source + " · " + s.name),
                ),
            ),
          Button(h, {
            label: "Stop " + s.name + " on port " + s.port,
            variant: "icon",
            icon: "X",
            disabled: !m.online,
            onClick: Msg.Servers({ id, slot: null, stop: s }),
          }),
        ),
    ),
  );
}

export function workspaceTools(
  h: H,
  m: Model,
  files: ReturnType<typeof diffFiles>,
  placement: "header" | "panel" | "menu",
) {
  const r = selected(m);
  const p = projectOf(m);
  const factory = r?.factory ?? p.factory;
  const panel = placement === "panel";
  const menu = placement === "menu";
  const editing = m.section === "Studio" || m.section === "Global Studio";
  const local = !r?.remote && !r?.cloud;
  const project = p.id !== scratchId;

  const actions = m.runningShells.some(
    (s) => s.id === m.thread && s.action?.exit === null,
  );

  function tool(
    name: string,
    icon: IconName,
    message: Msg,
    options: {
      active?: boolean;
      disabled?: boolean;
      compact?: boolean;
      live?: boolean;
      changes?: boolean;
      trailing?: boolean;
    } = {},
  ) {
    const row = menu || (panel && !options.compact);

    return h.button
      .class(
        row ? "rail-row" : "icon-only",
        options.active && "selected",
        options.live && "scripts-live",
      )
      .attrs({ type: "button", "aria-label": name, title: name })
      .attr("popovertarget", menu ? "workspace-menu" : undefined)
      .attr("popovertargetaction", menu ? "hide" : undefined)
      .attr(
        "aria-pressed",
        options.active === undefined ? undefined : String(options.active),
      )
      .disabled(!!options.disabled)
      .on("click", message)
      .children(
        Icon(h, icon),
        row && h.span.class("truncate").children(name),
        row &&
          (options.changes && files.length
            ? h.span.class("line").children(fileTotals(h, files))
            : options.trailing === false
              ? false
              : Icon(h, "ChevronRight", 13)),
      );
  }

  const editorName =
    local &&
    m.desktop &&
    (r || project) &&
    !r?.missing &&
    !editing &&
    m.editors[0];

  const launch =
    editorName &&
    tool(
      "Open in " + editorName,
      "CodeXml",
      Msg.Native({ id: r?.id ?? p.id, terminal: false, editor: editorName }),
      { trailing: false },
    );

  const pick =
    editorName &&
    m.editors.length > 1 &&
    tool("Choose editor", "ChevronDown", set("modal", "Choose editor"), {
      compact: true,
    });

  const workspace = [
    !editing &&
      r &&
      !r.missing &&
      (!r.remote || r.paired?.workspace) &&
      !r.cloud &&
      tool("Browse files", "Folder", Msg.Shortcut({ command: "files" }), {
        compact: true,
        active: m.section === "Files",
      }),
    local &&
      m.desktop &&
      (!!r || project) &&
      m.mac &&
      tool(
        "Open Terminal",
        "ArrowUpRight",
        Msg.Native({ id: r?.id ?? p.id, terminal: true }),
        { compact: true },
      ),
    r &&
      !r.remote &&
      !editing &&
      tool("Add HTML", "CodeXml", set("modal", "Add HTML"), { compact: true }),
  ];

  const scripts =
    !editing &&
    project &&
    (!r?.remote || r.paired?.actions) &&
    !r?.cloud &&
    !r?.sideChat &&
    tool("Project actions", "Play", Msg.OpenActions({ project: p.id }), {
      live: actions,
    });

  const quick =
    r && local && !editing && !r.missing && !r.folder && !r.sideChat;

  const git = [
    quick &&
      !panel &&
      tool("Switch branch", "GitBranch", Msg.QuickGit({ branches: true }), {
        disabled: m.busy || !m.online,
      }),
    quick &&
      tool("Commit", "GitCommitHorizontal", Msg.QuickGit({ branches: false }), {
        disabled: m.busy || !m.online,
      }),
    !sidebarWidth(m) &&
      canOpenPulls(m) &&
      tool("Pull requests", "GitPullRequest", openPulls(), {
        active: m.section === "Pull requests",
        disabled: m.pulls.loading,
      }),
    !editing &&
      r &&
      !r.cloud &&
      !r.missing &&
      !r.folder &&
      tool(
        files.length ? "Changes (" + files.length + ")" : "Changes",
        "FileDiff",
        set("section", "Changes"),
        {
          active: m.section === "Changes",
          changes: true,
        },
      ),
  ];

  const editor =
    !editing &&
    !p.folder &&
    tool(
      p.factory?.builtIn
        ? "Open project factory editor"
        : p.inherited
          ? "Edit global factory"
          : p.factory
            ? "Edit factory"
            : "Open project factory editor",
      "Pencil",
      p.factory?.builtIn ? Msg.EditLocal() : Msg.Edit(),
    );

  const factoryTools = [
    !editing &&
      factory?.path &&
      tool("Blueprint", "Workflow", set("section", "Blueprint"), {
        active: m.section === "Blueprint",
      }),
    (editing || factory?.path) &&
      tool("Workers", "Users", set("modal", "Workers")),
  ];

  const machine = r?.remote?.name ?? m.data.machine ?? "Local workspace";
  const pipelineVisible = !!factory?.path && !usesDirect(m);

  if (panel)
    return [
      h.div.class("workspace-section").children(
        h.div.class("line workspace-host").children(
          h.button
            .class("plain")
            .attr("title", machine)
            .on("click", set("modal", "Workspace"))
            .children(
              Icon(h, r?.remote ? "Server" : "Monitor", 17),
              h.span.class("workspace-status", m.online && "connected").attrs({
                "aria-label": m.online ? "Connected" : "Disconnected",
                title: m.online ? "Connected" : "Disconnected",
              }),
              h.span.class("workspace-name").children(machine),
            ),
          workspace,
        ),
        launch && h.div.class("line editor-launch").children(launch, pick),
        scripts,
        projectRows(h, m),
      ),
      (!p.folder || git.some(Boolean)) &&
        h.div.class("workspace-section").children(
          !p.folder &&
            h.button
              .class("rail-row")
              .attr("title", quick ? "Switch branch" : "Workspace")
              .disabled(!!quick && (m.busy || !m.online))
              .on(
                "click",
                quick
                  ? Msg.QuickGit({ branches: true })
                  : set("modal", "Workspace"),
              )
              .children(
                Icon(h, "GitBranch"),
                h.span.class("truncate").children(r?.branch || p.branch),
                Icon(h, "ChevronDown", 14),
              ),
          git,
          !pipelineVisible && factoryTools,
          (!pipelineVisible || !p.factory) && editor,
        ),
      local && r && !r.missing && serverRows(h, m, r.id),
    ];

  const controls = [
    ...workspace,
    launch,
    pick,
    scripts,
    ...git,
    ...factoryTools,
    editor,
  ];

  if (!controls.some(Boolean)) return false;

  if (!menu) return h.div.class("line workspace-shortcuts").children(controls);

  return [
    h.button
      .class("icon-only")
      .attrs({
        type: "button",
        "aria-label": "Workspace tools",
        title: "Workspace tools",
        popovertarget: "workspace-menu",
      })
      .children(Icon(h, "FolderGit2", 17)),
    h.div
      .class("workspace-menu")
      .attrs({ id: "workspace-menu", popover: "auto" })
      .children(controls),
  ];
}
