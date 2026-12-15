import { canOpenPulls, openPulls } from "../pulls/view.ts";
import { draftList } from "../drafts/view.ts";
import { visibleDrafts } from "../drafts/sessions.ts";
import { workspaces, type Run } from "../../../shared/contracts.ts";
import { needsReview, unread } from "../../../shared/attention.ts";
import { Button, Icon } from "../../components/controls.ts";
import { ThreadList } from "./ThreadList.ts";
import { Msg, set, projectOf, type Model } from "../../app/model.ts";
import { headingView, selectedBar } from "./groupView.ts";
import { matchThreads } from "./search.ts";
import { sidebarSearch } from "./sidebarSearch.ts";
import { groups, shelves, shelfClosed, type Heading } from "./organization.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";
import type { H } from "../../app/ui.ts";

function threadGroup(h: H, m: Model, group: Heading) {
  return h.section
    .key(group.key)
    .attr(
      "data-drop-group",
      ["Active", "Pinned", "Settled"].includes(group.section)
        ? group.key
        : undefined,
    )
    .children(
      (!!group.group ||
        !!group.project ||
        group.section === "Pinned" ||
        m.arranging ||
        m.filter !== "Threads") &&
        headingView(h, m, group),
      ThreadList(h, m, group.visible, group),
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

function shelf(h: H, m: Model, lists: Heading[], part: string) {
  const members = lists.filter((group) => group.section === part);
  const count = members.reduce((total, group) => total + group.rows.length, 0);

  if (!count && part !== "Settled") return;
  const closed = shelfClosed(m, part);
  const key = "shelf/" + part;

  let current: Run | undefined;

  if (closed && m.thread)
    for (const group of members) {
      current = group.rows.find((row) => row.id === m.thread);

      if (current) break;
    }

  const hint = current ? "Current thread · " + current.title : undefined;

  return h.section
    .key(key)
    .class("shelf")
    .children(
      h.h4(
        h.button
          .class("shelf-toggle")
          .attrs({
            "aria-expanded": String(!closed),
            "aria-label": part + " (" + count + ")",
          })
          .attr("aria-description", hint)
          .attr("title", hint)
          .on("click", Msg.Fold({ key, collapsed: !closed }))
          .children(
            part,
            current &&
              h.small
                .class("truncate tw:text-fg tw:text-[12px]")
                .children(current.title),
            h.span(String(count)),
            Icon(h, closed ? "ChevronRight" : "ChevronDown", 12),
          ),
      ),
      !closed &&
        h.div.class("scroll shelf-content").children(
          members.map((group) => threadGroup(h, m, group)),
          !count && h.small.class("empty-shelf").children("No settled threads"),
        ),
    );
}

export function Sidebar(h: H, m: Model, width: number) {
  const p = projectOf(m);
  const lists = groups(m);
  const drafts = visibleDrafts(m);
  const paletteKey = formatKey(m.mac, m.keys.palette);

  const main = lists.filter(
    (g) => m.filter !== "Threads" || !shelves.includes(g.section),
  );

  const matches = m.sidebarQuery.trim()
    ? matchThreads(
        m,
        lists.flatMap((g) => g.rows),
        m.sidebarQuery,
        true,
      )
    : [];

  const { field, results } = sidebarSearch(h, m, matches, drafts);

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
          shortcut: formatKey(m.mac, m.keys.sidebar),
          onClick: Msg.Toggle({ key: "side" }),
          icon: "PanelLeft",
          variant: "icon",
        }),
        h.button
          .class("wordmark")
          .attrs({
            "aria-label": "Command palette",
            title: "Command palette · " + paletteKey,
          })
          .on("click", Msg.Shortcut({ command: "palette" }))
          .children(h.strong("Factory"), " Code"),
        Button(h, {
          label: "Add project",
          shortcut: formatKey(m.mac, m.keys.add),
          onClick: set("modal", "Add project"),
          icon: "FolderPlus",
          variant: "icon",
          className: "right",
        }),
      ),
      h.div.class("tools").children(
        field,
        Button(h, {
          label: "Filter threads",
          onClick: set("modal", "Filter threads"),
          icon: "Folder",
          selected: filtered,
          variant: "icon",
        }),
        h.button
          .class("icon-only")
          .attrs({
            "aria-label": "New thread",
            title: "New thread · " + formatKey(m.mac, m.keys.new),
          })
          .on("click", (e) =>
            Msg.Shortcut({
              command:
                e.shift ||
                m.projectFilter ||
                m.narrow ||
                m.data.projects.length === 1
                  ? "newHere"
                  : "new",
            }),
          )
          .children(Icon(h, "SquarePen")),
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
      results ||
        h.div.class("groups").children(
          h.div.class("scroll primary-threads").children(
            !!drafts.length && draftList(h, m, drafts),
            main.map((group) => threadGroup(h, m, group)),
            !lists.length &&
              !drafts.length &&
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
            h.div
              .class("shelves")
              .children(shelves.map((part) => shelf(h, m, lists, part))),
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
            label: "Settings",
            shortcut: formatKey(m.mac, m.keys.settings),
            onClick: set("modal", "Settings"),
            icon: "Settings2",
            variant: "icon",
          }),
          canOpenPulls(m) &&
            Button(h, {
              label: "Pull requests",
              onClick: openPulls(),
              icon: "GitPullRequest",
              variant: "icon",
              selected: m.section === "Pull requests",
              disabled: m.pulls.loading,
            }),
          Button(h, {
            label: "Evaluations",
            icon: "FlaskConical",
            variant: "icon",
            onClick: set("modal", "Evaluations"),
          }),
          Button(h, {
            label: "Usage",
            shortcut: formatKey(m.mac, m.keys.usage),
            onClick: Msg.Shortcut({ command: "usage" }),
            icon: "ChartColumn",
            variant: "icon",
          }),
          Button(h, {
            label: "Run history",
            shortcut: formatKey(m.mac, m.keys.history),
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
            .attr("title", m.online ? "Local" : "Offline")
            .children(
              h.i.class("tiny-dot", m.online && "online"),
              h.span
                .class("tw:sr-only")
                .children(m.online ? "Local" : "Offline"),
            ),
        ),
      ),
    );
}
