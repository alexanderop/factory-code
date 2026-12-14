import { draftList } from "../drafts/view.ts";
import { visibleDrafts } from "../drafts/sessions.ts";
import { workspaces } from "../../../shared/contracts.ts";
import { needsReview, unread } from "../../../shared/attention.ts";
import { Button, Icon } from "../../components/controls.ts";
import { ThreadList } from "./ThreadList.ts";
import { Msg, set, projectOf, type Model } from "../../app/model.ts";
import { headingView, selectedBar } from "./groupView.ts";
import { groups } from "./organization.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";
import type { H } from "../../app/ui.ts";

export function Sidebar(h: H, m: Model, width: number) {
  const p = projectOf(m);
  const lists = groups(m);
  const drafts = visibleDrafts(m);
  const paletteKey = formatKey(m.mac, m.keys.palette);

  const snoozed = m.data.runs.filter(
    (r) =>
      !r.archived &&
      r.triage?.snooze &&
      (!m.projectFilter || r.project === m.projectFilter),
  ).length;

  const waiting = m.data.runs.filter(
    (r) => !r.sideChat && needsReview(r, m.data.approvals),
  ).length;

  const unseen = m.data.runs.filter(
    (r) =>
      !r.sideChat &&
      unread(r) &&
      (!m.projectFilter || r.project === m.projectFilter),
  );

  const filter = workspaces(m.data).find((p) => p.id === m.projectFilter);
  const filtered = m.filter !== "Threads" || !!filter;

  return h.aside
    .class("sidebar", m.arranging && "arranging")
    .attr("id", "thread-sidebar")
    .style({ width: width + "px" })
    .attr("inert", m.modal ? "" : undefined)
    .children(
      h.div.class("brand").children(
        Button(h, {
          label: "Hide sidebar",
          onClick: Msg.Toggle({ key: "side" }),
          icon: "PanelLeft",
          variant: "icon",
        }),
        h.span(h.strong("Factory"), " Code"),
      ),
      h.div.class("tools").children(
        Button(h, {
          label: "Search",
          onClick: set("modal", "Search"),
          icon: "Search",
          variant: "plain",
          className: "rail-search",
        }),
        h.button
          .class("key-hint")
          .attrs({
            "aria-label": "Command palette",
            title: "Command palette · " + paletteKey,
          })
          .on("click", Msg.Shortcut({ command: "palette" }))
          .children(h.kbd(paletteKey)),
        Button(h, {
          label: "Filter threads",
          onClick: set("modal", "Filter threads"),
          icon: "SlidersHorizontal",
          selected: filtered,
          variant: "icon",
        }),
        Button(h, {
          label: "Add project",
          onClick: set("modal", "Add project"),
          icon: "FolderPlus",
          variant: "icon",
        }),
        Button(h, {
          label: "New thread",
          onClick: Msg.Shortcut({ command: "new" }),
          icon: "SquarePen",
          variant: "icon",
        }),
      ),
      !m.modal &&
        unseen.length > 0 &&
        m.filter !== "Unread" &&
        m.filter !== "Archived" &&
        h.div.class("filter-row apart").children(
          Button(h, {
            label: "Unread (" + unseen.length + ")",
            icon: "Mail",
            variant: "plain",
            onClick: Msg.Filter({
              project: m.projectFilter,
              filter: "Unread",
            }),
          }),
          Button(h, {
            label: "Next unread",
            icon: "ArrowRight",
            variant: "icon",
            onClick: Msg.Shortcut({ command: "nextUnread" }),
          }),
        ),
      filtered &&
        h.div.class("filter-row apart").children(
          h.span
            .class("truncate")
            .children(
              [filter?.name, m.filter !== "Threads" ? m.filter : ""]
                .filter(Boolean)
                .join(" · "),
            ),
          Button(h, {
            label: "Clear filters",
            onClick: Msg.Filter({ project: "", filter: "Threads" }),
            icon: "X",
            variant: "icon",
          }),
        ),
      !!m.marked.length && !m.modal && selectedBar(h, m),
      m.arranging &&
        h.div.class("apart arrange-note").children(
          h.span("Arrange threads"),
          Button(h, {
            label: "Done",
            variant: "plain",
            icon: "Check",
            onClick: Msg.ArrangeMode(),
          }),
        ),
      h.div.class("groups scroll").children(
        !!drafts.length && draftList(h, m, drafts),
        lists.map((group) =>
          h.section
            .key(group.key)
            .attr(
              "data-drop-group",
              ["Active", "Pinned", "Settled"].includes(group.section)
                ? group.key
                : undefined,
            )
            .children(
              (lists.length !== 1 ||
                drafts.length > 0 ||
                filtered ||
                m.arranging ||
                group.section !== "Active" ||
                !!group.group ||
                !!group.project) &&
                headingView(h, m, group),
              ThreadList(h, m, group.visible, "sidebar", group),
              group.more > 0 &&
                Button(h, {
                  variant: "plain",
                  label: "Show more (" + group.more + " remaining)",
                  accessibleLabel: "Show more in " + group.title,
                  icon: "ChevronDown",
                  onClick: Msg.ShowMore({ key: group.key }),
                }),
            ),
        ),
        m.filter === "Threads" &&
          snoozed > 0 &&
          Button(h, {
            icon: "Moon",
            variant: "plain",
            label: "Snoozed (" + snoozed + ")",
            onClick: Msg.Filter({
              project: m.projectFilter,
              filter: "Snoozed",
            }),
          }),
        !lists.length &&
          !drafts.length &&
          !(m.filter === "Threads" && snoozed) &&
          h.div.class("empty-rail").children(
            h.small(filtered ? "No matching threads" : "No threads yet"),
            Button(h, {
              label: "Start a thread",
              onClick: Msg.New({ id: filter?.id ?? p.id }),
              icon: "Plus",
              variant: "plain",
            }),
          ),
      ),
      m.filter !== "Archived" &&
        h.div
          .class("section-drops")
          .children(
            (m.layout.projects
              ? ["Pinned", "Settled"]
              : ["Pinned", "Active", "Settled"]
            ).map((name) => h.div.attr("data-drop-group", name).children(name)),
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
                m.data.runs.filter(
                  (r) =>
                    !r.sideChat &&
                    (m.filter === "Archived" ? !r.archived : r.archived),
                ).length,
              ),
            ),
            Icon(h, "ChevronRight", 13),
          ),
        h.div.class("line").children(
          Button(h, {
            label: "Usage",
            onClick: Msg.Shortcut({ command: "usage" }),
            icon: "ChartColumn",
            variant: "icon",
          }),
          Button(h, {
            label: "Settings",
            onClick: set("modal", "Settings"),
            icon: "Settings2",
            variant: "icon",
          }),
          Button(h, {
            label: "Run history",
            onClick: set("modal", "Run history"),
            icon: "History",
            variant: "icon",
          }),
          h.button
            .class("plain inbox", m.filter === "Inbox" && "highlight")
            .attr("aria-label", "Inbox")
            .attr("title", "Approvals, unread replies and interruptions")
            .on(
              "click",
              Msg.Filter({
                project: "",
                filter: m.filter === "Inbox" ? "Threads" : "Inbox",
              }),
            )
            .children(Icon(h, "Inbox", 15), waiting > 0 && String(waiting)),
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
