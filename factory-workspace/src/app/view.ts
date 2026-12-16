import { previewFor } from "../features/activity/replies.ts";
import { hostRun } from "../adapters/hostRun.ts";
import { taskMenu } from "../features/tasks/view.ts";
import { promptIndex } from "../features/threads/promptIndex.ts";
import { historyTarget } from "../features/threads/history.ts";
import { formatKey } from "../features/shortcuts/shortcuts.ts";
import { issueButton, issuePanel } from "../features/issues/view.ts";
import {
  coversChat,
  dockedIssue,
  panelOf,
  visibleIssue,
} from "../features/workspacePanel/state.ts";
import { workspacePanel } from "../features/workspacePanel/view.ts";
import { workspaceStyle } from "../features/appearance/runtime.ts";
import { factoryLink } from "../features/studio/runView.ts";
import { directFactoryNotice } from "../features/threads/factoryDraft.ts";
import { workspaceTools } from "./workspaceTools.ts";
import { transferPanel } from "../features/environments/view.ts";

import { scratchId } from "../../shared/contracts.ts";
import { banners } from "../features/notifications/view.ts";
import { undoNotice } from "../features/threads/groupView.ts";
import { pullPanel } from "../features/pulls/view.ts";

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
import { NewThread, DraftActions } from "../features/threads/NewThread.ts";
import { Composer } from "../features/threads/Composer.ts";
import {
  Msg,
  set,
  selected,
  projectOf,
  studioTarget,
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

  const studioBar = m.embedded && editing && "host-studio";
  const panel = panelOf(m);

  const panelAvailable =
    !editing && !full && (r ? !r.cloud : m.runner === "local");

  const issues =
    r && !r.remote && !r.cloud && m.section === "Activity"
      ? r.issueLinks?.items
      : undefined;

  const issue = visibleIssue(m);

  const show =
    panelAvailable && m.section === "Activity" && !issue && panel.open;

  const panelCoversChat = show && coversChat(m, panel);

  const splitFiles = besideFiles(m);
  const shell = !!r && m.shell && canOpenTerminal(m);
  const files = r ? diffFiles(r) : [];
  const width = sidebarWidth(m);

  return h.div
    .onMount(
      workspaceStyle({
        appearance: m.appearance,
        systemDark: m.systemDark,
        project: p?.id ?? "",
      }),
    )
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
          m.embedded &&
            r?.factory.path &&
            !r.cloud &&
            m.section === "Activity" &&
            !show &&
            h.span
              .key("host-run-" + r.id)
              .attr("hidden", "")
              .onMount(
                hostRun({
                  run: r,
                  disabled: m.busy || !m.online || !!m.modal,
                  covered:
                    !!m.modal ||
                    !!m.data.approvals?.some((job) => job.id === r.id) ||
                    m.followUp,
                  tools: m.activity.tools,
                  stopping:
                    m.stopping[r.id] ===
                    r.entries.findLastIndex((e) => e.kind === "request"),
                  preview: previewFor(m, r) ?? null,
                }),
              ),
          h.header.class("topbar", studioBar).children(
            !width &&
              Button(h, {
                label: "Show sidebar",
                shortcut: formatKey(m.mac, m.keys.sidebar),
                onClick: Msg.Toggle({ key: "side" }),
                icon: "PanelLeft",
                variant: "icon",
              }),
            !m.embedded &&
              !m.narrow &&
              h.div.class("chat-history").children(
                Button(h, {
                  label: "Go back in chats",
                  shortcut: formatKey(m.mac, m.keys.back),
                  icon: "ArrowLeft",
                  variant: "icon",
                  disabled: m.busy || !historyTarget(m, "back"),
                  onClick: Msg.Shortcut({ command: "back" }),
                }),
                Button(h, {
                  label: "Go forward in chats",
                  shortcut: formatKey(m.mac, m.keys.forward),
                  icon: "ArrowRight",
                  variant: "icon",
                  disabled: m.busy || !historyTarget(m, "forward"),
                  onClick: Msg.Shortcut({ command: "forward" }),
                }),
              ),
            h.button
              .class("plain project-name")
              .attr("data-project-menu", p.id === scratchId ? undefined : p.id)
              .attr(
                "aria-label",
                p.id === scratchId ? "Scratch workspace" : p.name,
              )
              .on("click", set("modal", "Workspace"))
              .children(
                ProjectMark(h, p.name, p.profile, p.image),
                h.span.class("truncate").children(p.name),
              ),
            h.span.class("slash").children("/"),
            r && m.section === "Activity"
              ? h.button
                  .class("thread-actions-trigger")
                  .attrs({
                    type: "button",
                    "aria-label": "Thread actions",
                    "aria-description": r.title,
                    "aria-haspopup": "dialog",
                    "aria-expanded": String(m.modal === "Thread actions"),
                    title: r.title,
                  })
                  .on("click", set("modal", "Thread actions"))
                  .children(
                    h.strong.class("truncate").children(r.title),
                    Icon(h, "ChevronDown", 14),
                  )
              : h.strong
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
                taskMenu(h, m),
                issues?.length && r ? issueButton(h, r, !!issue) : false,
                r &&
                  m.section === "Activity" &&
                  !m.activityFind.open &&
                  !panelCoversChat &&
                  promptIndex(h, r),
                r &&
                  Button(h, {
                    label: "Thread options",
                    onClick: set("modal", "Thread options"),
                    icon: "MoreHorizontal",
                    variant: "icon",
                  }),
                workspaceTools(h, m, files),
                canOpenTerminal(m) &&
                  Button(h, {
                    label: "Toggle terminal",
                    shortcut: formatKey(m.mac, m.keys.terminal),
                    onClick: Msg.Shortcut({ command: "terminal" }),
                    icon: "PanelBottom",
                    selected: m.shell && !m.shellRight,
                    variant: "icon",
                  }),
                panelAvailable &&
                  Button(h, {
                    label: "Toggle right panel",
                    shortcut: formatKey(m.mac, m.keys.panel),
                    onClick: Msg.Toggle({ key: "panel" }),
                    icon: "PanelRight",
                    selected: show,
                    variant: "icon",
                    className:
                      r?.status === "waiting" &&
                      (!show || panel.active !== "Factory")
                        ? "approval-pending"
                        : "",
                  }),
              ),
          ),
          h.div.class("body").children(
            h.section
              .class(
                "center",
                !r && m.section === "Activity" && "draft-stage scroll",
              )
              .attr("inert", panelCoversChat ? "" : undefined)
              .children(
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
                r &&
                  !r.cloud &&
                  m.section === "Activity" &&
                  (r.factory.path
                    ? (!m.embedded || show) &&
                      (!show || panel.active !== "Factory") &&
                      factoryLink(h, r.factory, r)
                    : directFactoryNotice(h, m, r, p)),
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
                                  .attr(
                                    "aria-label",
                                    "Conversation beside files",
                                  )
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
                !r && m.section === "Activity" && DraftActions(h, m),
                r &&
                  shell &&
                  (!show || !m.shellRight) &&
                  terminalPanel(h, m, r.remote?.name || r.branch || p.name),
              ),
            issue && r && issuePanel(h, m, r, issue, dockedIssue(m)),
            show && workspacePanel(h, m, panel, files),
          ),
        ),
      !m.modal && banners(h, m),
      !m.modal && undoNotice(h, m),
      m.modal && dialog(h, m),
    );
}
