import { scratchId } from "../../shared/contracts.ts";
import { Icon, type IconName } from "../components/controls.ts";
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
            : Icon(h, "ChevronRight", 13)),
      );
  }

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

  const git = [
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
      p.inherited
        ? "Edit global factory"
        : p.factory
          ? "Edit factory"
          : "Open project factory editor",
      "Pencil",
      Msg.Edit(),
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

  const pipelineVisible = !!factory?.path && !usesDirect(m);

  if (panel)
    return [
      h.div.class("workspace-section").children(
        h.div.class("line workspace-host").children(
          h.button
            .class("plain")
            .on("click", set("modal", "Workspace"))
            .children(
              Icon(h, r?.remote ? "Server" : "Monitor", 17),
              h.span
                .class("truncate")
                .children(r?.remote?.name ?? "Local workspace"),
            ),
          workspace,
        ),
        scripts,
        projectRows(h, m),
      ),
      (!p.folder || git.some(Boolean)) &&
        h.div.class("workspace-section").children(
          !p.folder &&
            h.button
              .class("rail-row")
              .on("click", set("modal", "Workspace"))
              .children(
                Icon(h, "GitBranch"),
                h.span.class("truncate").children(r?.branch || p.branch),
                Icon(h, "ChevronDown", 14),
              ),
          git,
          !pipelineVisible && factoryTools,
          (!pipelineVisible || !p.factory) && editor,
        ),
    ];

  const controls = [...workspace, scripts, ...git, ...factoryTools, editor];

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
