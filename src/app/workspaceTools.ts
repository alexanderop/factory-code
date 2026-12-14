import { scratchId } from "../../shared/contracts.ts";
import { Button, Icon, type IconName } from "../components/controls.ts";
import { fileTotals } from "../components/Patch.ts";
import { projectActions } from "../features/actions/view.ts";
import { sidebarWidth } from "../features/threads/width.ts";
import { canOpenPulls, openPulls } from "../features/pulls/view.ts";
import type { diffFiles } from "../features/threads/diff.ts";
import { Msg, projectOf, selected, set, type Model } from "./model.ts";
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
) {
  const r = selected(m);
  const p = projectOf(m);
  const factory = r?.factory ?? p.factory;
  const editing = m.section.endsWith("Studio");
  const local = !r?.remote && !r?.cloud;
  const project = p.id !== scratchId;

  const quick =
    r && local && !editing && !r.missing && !r.folder && !r.sideChat;

  const machine = r?.remote?.name ?? m.data.machine ?? "Local workspace";

  const editor =
    local &&
    m.desktop &&
    (r || project) &&
    !r?.missing &&
    !editing &&
    m.editors[0];

  const actions =
    !editing &&
    project &&
    (!r?.remote || r.paired?.actions) &&
    !r?.cloud &&
    !r?.sideChat;

  const busy = m.busy || !m.online;

  const small = (label: string, icon: IconName, onClick: Msg) =>
    Button(h, { label, icon, onClick, variant: "icon" });

  const row = (label: string, icon: IconName, onClick: Msg, disabled = false) =>
    h.button
      .class("rail-row")
      .attrs({ type: "button", "aria-label": label, title: label })
      .disabled(disabled)
      .on("click", onClick)
      .children(
        Icon(h, icon),
        h.span.class("truncate").children(label),
        Icon(h, "ChevronRight", 14),
      );

  return [
    h.button
      .class("icon-only details-trigger", m.detailsOpen && "selected")
      .attrs({
        type: "button",
        "aria-label": "Toggle thread details",
        title: "Thread details",
        popovertarget: "workspace-menu",
        "aria-expanded": String(m.detailsOpen),
      })
      .children(Icon(h, "SquareMenu", 17)),
    h.section
      .class("workspace-menu")
      .attrs({
        id: "workspace-menu",
        popover: "auto",
        "aria-label": "Workspace tools",
      })
      .children(
        h.div.class("workspace-section").children(
          h.div.class("line workspace-host").children(
            h.button
              .class("plain")
              .attr("title", machine)
              .on("click", set("modal", "Workspace"))
              .children(
                Icon(h, r?.remote ? "Server" : "Monitor", 17),
                h.span
                  .class("workspace-status", m.online && "connected")
                  .attrs({
                    "aria-label": m.online ? "Connected" : "Disconnected",
                    title: m.online ? "Connected" : "Disconnected",
                  }),
                h.span.class("workspace-name").children(machine),
              ),
            !editing &&
              r &&
              !r.missing &&
              (!r.remote || r.paired?.workspace) &&
              !r.cloud &&
              small(
                "Browse files",
                "Folder",
                Msg.Shortcut({ command: "files" }),
              ),
            local &&
              m.desktop &&
              (!!r || project) &&
              m.mac &&
              small(
                "Open Terminal",
                "ArrowUpRight",
                Msg.Native({ id: r?.id ?? p.id, terminal: true }),
              ),
          ),
          editor &&
            h.div.class("line editor-launch").children(
              Button(h, {
                className: "rail-row",
                label: "Open in " + editor,
                icon: "CodeXml",
                variant: "plain",
                onClick: Msg.Native({
                  id: r?.id ?? p.id,
                  terminal: false,
                  editor,
                }),
              }),
              m.editors.length > 1 &&
                small(
                  "Choose editor",
                  "ChevronDown",
                  set("modal", "Choose editor"),
                ),
            ),
          actions && projectActions(h, m, p.id),
        ),
        !p.folder &&
          h.div.class("workspace-section").children(
            h.div.class("line").children(
              h.button
                .class("rail-row")
                .attr("title", quick ? "Switch branch" : "Workspace")
                .disabled(!!quick && busy)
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
              quick &&
                Button(h, {
                  label: "Commit",
                  icon: "GitCommitHorizontal",
                  variant: "icon",
                  disabled: busy,
                  onClick: Msg.QuickGit({ branches: false }),
                }),
              !editing &&
                r &&
                !r.cloud &&
                !r.missing &&
                h.button
                  .class("plain line")
                  .attrs({
                    title: "Changes",
                    "aria-label": files.length
                      ? "Changes (" + files.length + ")"
                      : "Changes",
                  })
                  .on("click", set("section", "Changes"))
                  .children(
                    Icon(h, "FileDiff"),
                    files.length > 0 && fileTotals(h, files),
                  ),
            ),
            !sidebarWidth(m) &&
              canOpenPulls(m) &&
              row(
                "Pull requests",
                "GitPullRequest",
                openPulls(),
                m.pulls.loading,
              ),
          ),
        local && r && !r.missing && serverRows(h, m, r.id),
        h.div
          .class("workspace-section details-more")
          .children(
            !editing &&
              r &&
              !r.remote &&
              small("Add HTML", "CodeXml", set("modal", "Add HTML")),
            !editing &&
              factory?.path &&
              small("Blueprint", "Workflow", set("section", "Blueprint")),
            (editing || factory?.path) &&
              small("Workers", "Users", set("modal", "Workers")),
            !editing &&
              !p.folder &&
              small(
                p.factory?.builtIn || !p.factory
                  ? "Open project factory editor"
                  : p.inherited
                    ? "Edit global factory"
                    : "Edit factory",
                "Pencil",
                p.factory?.builtIn ? Msg.EditLocal() : Msg.Edit(),
              ),
          ),
      ),
  ];
}
