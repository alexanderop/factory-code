import { projectButton, projectRows } from "../features/actions/view.ts";
import { transferPanel } from "../features/environments/view.ts";
import { canAsk, children } from "../../shared/sideChats.ts";
import { sidePanel } from "../features/sideChats/view.ts";
import { visiblePanel } from "../features/sideChats/update.ts";
import { scratchId } from "../../shared/contracts.ts";
import { banners } from "../features/notifications/view.ts";
import { undoNotice } from "../features/threads/groupView.ts";
import { pullPanel, openPulls } from "../features/pulls/view.ts";
import { browserPanel } from "../features/browser/view.ts";
import { besideFiles } from "../features/viewer/state.ts";
import { fileBrowser } from "../features/files/view.ts";
import { canOpenTerminal } from "../features/terminal/layout.ts";
import { terminalPanel } from "../features/terminal/view.ts";
import { Button, Icon } from "../components/controls.ts";
import { ProjectMark } from "../components/ThreadItem.ts";
import { diffFiles } from "../features/threads/diff.ts";
import { sidebarWidth, resizeHandle } from "../features/threads/width.ts";
import { Sidebar } from "../features/threads/Sidebar.ts";
import { Changes } from "../features/git/view.ts";
import { Transcript } from "../features/threads/Transcript.ts";
import { NewThread } from "../features/threads/NewThread.ts";
import { Composer } from "../features/threads/Composer.ts";
import {
  Msg,
  set,
  selected,
  projectOf,
  studioTarget,
  usesDirect,
  type Model,
} from "./model.ts";
import { studio } from "../features/studio/view.ts";
import type { H } from "./ui.ts";
import { pipeline } from "../features/studio/blueprint.ts";
import { dialog } from "./dialog.ts";

export function view(h: H, m: Model) {
  if (!m.loaded)
    return h.div
      .class("splash")
      .children(
        Icon(h, "LoaderCircle", 21),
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

  const remote = !!r?.cloud || (!r && (m.runner !== "local" || usesDirect(m)));

  const browser =
    r && !r.cloud && (!r.remote || r.paired?.workspace) && m.preview.open;

  const aside = visiblePanel(m);
  const splitFiles = besideFiles(m);

  const shell = !!r && m.shell && canOpenTerminal(m);

  const dock =
    shell && m.shellRight && !m.compact && !aside && !browser && !m.shellLarge;

  const show =
    !dock &&
    !aside &&
    !browser &&
    m.section !== "Pull requests" &&
    m.section !== "Files" &&
    !remote &&
    m.panel &&
    !!f?.path &&
    !full &&
    !editing;

  const files = r ? diffFiles(r) : [];
  const count = files.length;

  const width = sidebarWidth(m);

  return h.div
    .class(
      "shell",
      !!width && "with-side",
      m.sidebarPreview !== null && "resizing",
    )
    .children(
      h.div
        .class("activity-speech")
        .attrs({ "aria-live": "polite", "aria-atomic": "true" })
        .children(m.announce),
      !!width && Sidebar(h, m, width),
      !m.narrow && resizeHandle(h, m, width),
      h.main
        .class("main")
        .attr(
          "data-local-thread",
          r && !r.archived && !r.remote && !r.cloud ? r.id : undefined,
        )
        .attr("inert", m.modal ? "" : undefined)
        .children(
          h.header.class("topbar").children(
            !width &&
              Button(h, {
                label: "Show sidebar",
                onClick: Msg.Toggle({ key: "side" }),
                icon: "PanelLeft",
                variant: "icon",
              }),
            h.button
              .class("plain project-name")
              .attr(
                "aria-label",
                p.id === scratchId ? "Scratch workspace" : p.name,
              )
              .on("click", set("modal", "Workspace"))
              .children(
                ProjectMark(h, p.name),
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
                    : m.section === "Changes" ||
                        m.section === "Files" ||
                        m.section === "Pull requests"
                      ? m.section
                      : (r?.title ?? "New thread"),
              ),
            h.div
              .key(p.id + "/" + m.thread)
              .class("right")
              .children(
                m.section !== "Activity" &&
                  Button(h, {
                    label: "Activity",
                    onClick: set("section", "Activity"),
                    icon: "MessageSquare",
                    variant: "plain",
                    className: "back-link",
                  }),
                editing &&
                  target.id === "global" &&
                  Button(h, {
                    label: "Global defaults",
                    onClick: set("modal", "Global defaults"),
                    icon: "Settings2",
                    variant: "plain",
                  }),
                !editing &&
                  r &&
                  !r.missing &&
                  (!r.remote || r.paired?.workspace) &&
                  !r.cloud &&
                  Button(h, {
                    label: "Browse files",
                    icon: "Files",
                    variant: "icon",
                    onClick: Msg.Shortcut({ command: "files" }),
                    selected: m.section === "Files",
                  }),
                !editing &&
                  r &&
                  !r.cloud &&
                  !r.missing &&
                  !r.folder &&
                  Button(h, {
                    label: "Changes" + (count ? " (" + count + ")" : ""),
                    onClick: set("section", "Changes"),
                    icon: "FileDiff",
                    selected: m.section === "Changes",
                    variant: "icon",
                  }),
                !editing &&
                  !p.folder &&
                  !r?.missing &&
                  !r?.remote &&
                  !r?.cloud &&
                  Button(h, {
                    label: "Pull requests",
                    icon: "GitPullRequest",
                    variant: "icon",
                    onClick: openPulls(),
                    selected: m.section === "Pull requests",
                    disabled: m.pulls.loading,
                  }),
                !editing &&
                  f?.path &&
                  Button(h, {
                    label: "Blueprint",
                    onClick: set("section", "Blueprint"),
                    icon: "Workflow",
                    selected: full,
                    variant: "icon",
                  }),
                (editing || f?.path) &&
                  Button(h, {
                    label: "Workers",
                    onClick: set("modal", "Workers"),
                    icon: "Users",
                    variant: "icon",
                  }),
                !editing &&
                  !p.folder &&
                  Button(h, {
                    label: p.inherited
                      ? "Edit global factory"
                      : p.factory
                        ? "Edit factory"
                        : "Open project factory editor",
                    onClick: Msg.Edit(),
                    icon: "Pencil",
                    variant: "icon",
                  }),
                r &&
                  canAsk(r) &&
                  !r.design &&
                  m.data.runs.some(
                    (c) => c.delegation?.parent === r.id && !c.archived,
                  ) &&
                  Button(h, {
                    label: "Manage subagents",
                    variant: "icon",
                    icon: "Users",
                    selected: m.data.runs.some(
                      (c) =>
                        c.delegation?.parent === r.id && c.status === "running",
                    ),
                    onClick: set("modal", "Subagents"),
                  }),
                r &&
                  canAsk(r) &&
                  Button(h, {
                    label: "Side chats",
                    variant: "icon",
                    icon: "MessageSquare",
                    selected: !!aside,
                    onClick: children(m.data.runs, r.id).length
                      ? set("modal", "Side chats")
                      : Msg.NewSide({ quote: "" }),
                    disabled: m.busy || !m.online,
                  }),
                !editing &&
                  p.id !== scratchId &&
                  (!r?.remote || r.paired?.actions) &&
                  !r?.cloud &&
                  !r?.sideChat &&
                  projectButton(h, m, p.id),
                r &&
                  !r.cloud &&
                  (!r.remote || r.paired?.workspace) &&
                  Button(h, {
                    label: "Toggle browser",
                    onClick: Msg.Shortcut({ command: "browser" }),
                    icon: "Globe",
                    selected: m.preview.open,
                    variant: "icon",
                  }),
                canOpenTerminal(m) &&
                  Button(h, {
                    label: "Toggle terminal",
                    onClick: Msg.Shortcut({ command: "terminal" }),
                    icon: "Terminal",
                    selected: m.shell,
                    variant: "icon",
                  }),
                !r?.remote &&
                  !r?.cloud &&
                  m.desktop &&
                  (!!r || p.id !== scratchId) &&
                  m.mac &&
                  Button(h, {
                    label: "Open Terminal",
                    onClick: Msg.Native({ id: r?.id ?? p.id, terminal: true }),
                    icon: "ArrowUpRight",
                    variant: "icon",
                  }),
                r &&
                  !r.remote &&
                  !editing &&
                  Button(h, {
                    label: "Add HTML",
                    onClick: set("modal", "Add HTML"),
                    icon: "CodeXml",
                    variant: "icon",
                  }),
                r &&
                  Button(h, {
                    label: "Thread options",
                    onClick: set("modal", "Thread options"),
                    icon: "MoreHorizontal",
                    variant: "icon",
                  }),
                !editing &&
                  f?.path &&
                  Button(h, {
                    label: "Toggle factory panel",
                    onClick: Msg.Toggle({ key: "panel" }),
                    icon: "PanelRight",
                    selected: show,
                    variant: "icon",
                    disabled: !!full || editing || remote,
                  }),
              ),
          ),
          h.div.class("body").children(
            h.section.class("center").children(
              !m.modal && transferPanel(h, m),
              !m.online &&
                h.div
                  .class("error")
                  .children("Server disconnected. Reconnecting…"),
              m.error &&
                !m.modal &&
                h.div.class("error apart").children(
                  m.error,
                  Button(h, {
                    label: "Dismiss error",
                    onClick: set("error", ""),
                    icon: "X",
                    variant: "icon",
                  }),
                ),
              editing
                ? studio(h, m, target)
                : m.section === "Pull requests"
                  ? pullPanel(h, m)
                  : full
                    ? pipeline(h, m, f, r, true)
                    : m.section === "Files" &&
                        r &&
                        (!r.remote || r.paired?.workspace) &&
                        !r.cloud
                      ? h.div
                          .key("files-" + r.id)
                          .class("file-space", splitFiles && "split-files")
                          .children(
                            fileBrowser(h, m, r),
                            splitFiles &&
                              h.section
                                .class("file-chat")
                                .attr("aria-label", "Conversation beside files")
                                .children(
                                  Transcript(h, m, r, files),
                                  Composer(h, m, r),
                                ),
                          )
                      : m.section === "Changes" && r
                        ? Changes(h, m, r, files)
                        : r
                          ? Transcript(h, m, r, files)
                          : NewThread(h, m),
              m.section === "Activity" && Composer(h, m, r),
              r &&
                shell &&
                !dock &&
                terminalPanel(h, m, r.remote?.name || r.branch || p.name),
            ),
            dock &&
              r &&
              h.aside
                .class("terminal-dock")
                .attr("aria-label", "Terminal tabs")
                .children(
                  terminalPanel(
                    h,
                    m,
                    r.remote?.name || r.branch || p.name,
                    true,
                  ),
                ),
            aside && r && sidePanel(h, m, r, aside),
            browser && browserPanel(h, m),
            show &&
              h.div.class("right-panel scroll").children(
                h.div.class("side-card").children(
                  h.button
                    .class("rail-row")
                    .on("click", set("modal", "Workspace"))
                    .children(
                      Icon(h, "Monitor", 16),
                      "Local workspace",
                      Icon(h, "Folder", 15),
                    ),
                  h.button
                    .class("rail-row")
                    .on("click", set("modal", "Workspace"))
                    .children(
                      Icon(h, "GitBranch", 15),
                      h.span.class("truncate").children(r?.branch ?? p.branch),
                      Icon(h, "ChevronDown", 14),
                    ),
                  r &&
                    h.button
                      .class("rail-row")
                      .on("click", set("section", "Changes"))
                      .children(
                        Icon(h, "FileDiff", 15),
                        h.span("Changed files"),
                        h.span(String(count)),
                      ),
                  projectRows(h, m),
                ),
                pipeline(h, m, f, r),
              ),
          ),
        ),
      !m.modal && banners(h, m),
      !m.modal && undoNotice(h, m),
      m.modal && dialog(h, m),
    );
}
