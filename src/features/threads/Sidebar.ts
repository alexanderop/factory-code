import { draftList } from "../drafts/view.ts";
import { visibleDrafts } from "../drafts/sessions.ts";
import { workspaces } from "../../../shared/contracts.ts";
import { needsReview, unread } from "../../../shared/attention.ts";
import { Button, Icon } from "../../components/controls.ts";
import { ThreadList } from "./ThreadList.ts";
import { Msg, set, projectOf, type Model } from "../../app/model.ts";
import { headingView, selectedBar } from "./groupView.ts";
import {
  groups,
  settledClosed,
  settledKey,
  type Heading,
} from "./organization.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";
import type { H } from "../../app/ui.ts";

function threadGroup(h: H, m: Model, group: Heading, showHeading: boolean) {
  return h.section
    .key(group.key)
    .attr(
      "data-drop-group",
      ["Active", "Pinned", "Settled"].includes(group.section)
        ? group.key
        : undefined,
    )
    .children(
      (!!group.group || !!group.project || showHeading) &&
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
    );
}

function settledShelf(h: H, m: Model, members: Heading[]) {
  const count = members.reduce((total, group) => total + group.rows.length, 0);
  const closed = settledClosed(m);

  return h.section.class("shelf").children(
    h.h4(
      h.button
        .class("shelf-toggle")
        .attrs({
          "aria-expanded": String(!closed),
          "aria-label": "Settled (" + count + ")",
        })
        .on("click", Msg.Fold({ key: settledKey, collapsed: !closed }))
        .children(
          "Settled",
          h.span(String(count)),
          Icon(h, closed ? "ChevronRight" : "ChevronDown", 12),
        ),
    ),
    !closed &&
      h.div.class("scroll").children(
        members.map((group) => threadGroup(h, m, group, false)),
        !count && h.small.class("empty-shelf").children("No settled threads"),
      ),
  );
}

export function Sidebar(h: H, m: Model, width: number) {
  const p = projectOf(m);
  const lists = groups(m);

  const main = lists.filter(
    (group) => m.filter !== "Threads" || group.section !== "Settled",
  );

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
      h.div.class("groups").children(
        h.div.class("scroll primary-threads").children(
          !!drafts.length && draftList(h, m, drafts),
          main.map((group) =>
            threadGroup(
              h,
              m,
              group,
              main.length !== 1 ||
                drafts.length > 0 ||
                filtered ||
                m.arranging ||
                group.section !== "Active",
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
        m.filter === "Threads" &&
          settledShelf(
            h,
            m,
            lists.filter((group) => group.section === "Settled"),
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
          Button(h, {
            label: m.filter === "Archived" ? "Active threads" : "Archived",
            icon: "Archive",
            variant: "icon",
            selected: m.filter === "Archived",
            onClick: Msg.Filter({
              project: m.projectFilter,
              filter: m.filter === "Archived" ? "Threads" : "Archived",
            }),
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
