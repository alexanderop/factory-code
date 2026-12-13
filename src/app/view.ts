import { Button, Icon } from "../components/controls.ts";
import { ProjectMark } from "../components/ThreadItem.ts";
import { diffFiles } from "../features/threads/diff.ts";
import { Sidebar } from "../features/threads/Sidebar.ts";
import { Transcript, Changes } from "../features/threads/Transcript.ts";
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
  const show = !remote && m.panel && !!f?.path && !full && !editing;
  const files = r ? diffFiles(r) : [];
  const count = files.length;

  return h.div.class("shell", m.side && "with-side").children(
    m.side && Sidebar(h, m),
    h.main
      .class("main")
      .attr("inert", m.modal ? "" : undefined)
      .children(
        h.header.class("topbar").children(
          !m.side &&
            Button(h, {
              label: "Show sidebar",
              onClick: Msg.Toggle({ key: "side" }),
              icon: "PanelLeft",
              variant: "icon",
            }),
          h.button
            .class("plain project-name")
            .attr("aria-label", p.name)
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
                  : m.section === "Changes"
                    ? "Changes"
                    : (r?.title ?? "New thread"),
            ),
          h.div.class("right").children(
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
              !r.cloud &&
              Button(h, {
                label: "Changes" + (count ? " (" + count + ")" : ""),
                onClick: set("section", "Changes"),
                icon: "FileDiff",
                selected: m.section === "Changes",
                variant: "icon",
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
            !r?.remote &&
              !r?.cloud &&
              m.desktop &&
              m.mac &&
              Button(h, {
                label: "Open Terminal",
                onClick: Msg.Native({ id: r?.id ?? p.id, terminal: true }),
                icon: "Terminal",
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
              : full
                ? pipeline(h, m, f, r, true)
                : m.section === "Changes" && r
                  ? Changes(h, r, files)
                  : r
                    ? Transcript(h, m, r, files)
                    : NewThread(h, m),
            m.section === "Activity" && Composer(h, m, r),
          ),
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
              ),
              pipeline(h, m, f, r),
            ),
        ),
      ),
    m.modal && dialog(h, m),
  );
}
