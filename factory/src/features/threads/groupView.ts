import { ProjectMark } from "../../components/ThreadItem.ts";
import { moveControls } from "./ordering.ts";
import { freshButton } from "./forks.ts";
import { moveButton } from "./relocation.ts";
import { scratchId, workspaces } from "../../../shared/contracts.ts";
import { readActions } from "../notifications/view.ts";
import { unread } from "../../../shared/attention.ts";
import { Action, type Run } from "../../../shared/contracts.ts";
import {
  groupKey,
  openGroups,
  SidebarChange,
  target,
} from "../../../shared/sidebar.ts";
import { Msg, type Model, set, send } from "../../app/model.ts";
import { active, type H, TextInput } from "../../app/ui.ts";
import { Actions, Button, Icon } from "../../components/controls.ts";
import { groups, type Heading } from "./organization.ts";
import { snoozePanel } from "./triage.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";

export function headingView(h: H, m: Model, g: Heading) {
  if ((!g.group && !g.project) || g.section === "Archived")
    return h.h4
      .class(
        "thread-heading",
        g.section === "Pinned" &&
          m.filter === "Threads" &&
          !m.arranging &&
          "tw:sr-only",
      )
      .children(g.title, h.small(String(g.rows.length)));

  const attention =
    g.collapsed &&
    g.rows.some(
      (r) =>
        unread(r) ||
        active(r) ||
        r.status === "failed" ||
        r.status === "interrupted",
    );

  const project =
    g.project && g.project !== scratchId
      ? m.data.projects.find((p) => p.id === g.project)
      : undefined;

  return h.div
    .class("group-heading")
    .attr("data-project-menu", project?.id)
    .attr(
      "draggable",
      g.group &&
        !m.projectFilter &&
        (g.section === "Active" || g.section === "Pinned")
        ? "true"
        : undefined,
    )
    .attr("data-group-menu", g.project ? undefined : g.key)
    .children(
      h.h4.class("thread-heading").children(
        h.button
          .class("fold-group")
          .attrs({ "aria-expanded": String(!g.collapsed), title: g.title })
          .on("click", Msg.Fold({ key: g.key, collapsed: !g.collapsed }))
          .children(
            Icon(h, g.collapsed ? "ChevronRight" : "ChevronDown", 13),
            project?.profile?.icon || project?.profile?.color || project?.image
              ? ProjectMark(h, project.name, project.profile, project.image)
              : g.project && Icon(h, "Folder", 14),
            h.span
              .class("truncate")
              .children(
                h.span.class("tw:sr-only").children(g.section + " · "),
                g.name,
              ),
            h.small(String(g.rows.length)),
            attention &&
              h.span
                .class("group-dot")
                .attr("title", "Activity in this group")
                .children("●"),
          ),
      ),
      project &&
        Button(h, {
          variant: "icon",
          icon: "MoreHorizontal",
          label: "Project menu for " + project.name,
          onClick: Msg.ManageProject({ id: project.id, page: "Project menu" }),
        }),
      !g.project &&
        Button(h, {
          variant: "icon",
          icon: "MoreHorizontal",
          label: "Group actions for " + g.title,
          disabled: m.busy,
          onClick: Msg.OpenGroup({ heading: g.key, id: "" }),
        }),
    );
}

export function selectedBar(h: H, m: Model) {
  return h.div.class("filter-row apart").children(
    Button(h, {
      variant: "plain",
      label: "Organize selected (" + m.marked.length + ")",
      icon: "MoreHorizontal",
      onClick: Msg.OpenGroup({ id: "", heading: "" }),
    }),
    Button(h, {
      variant: "icon",
      icon: "X",
      label: "Clear selection",
      onClick: Msg.Mark({ id: "", range: false }),
    }),
  );
}

export function undoNotice(h: H, m: Model) {
  const first = m.receipts[0];

  const discarded = m.discards.length;

  if (!first && !discarded) return;
  const count = m.receipts.reduce((sum, r) => sum + r.count, 0);

  const title = discarded
    ? discarded === 1
      ? "Draft discarded"
      : discarded + " drafts discarded"
    : first.label === "Renamed group"
      ? first.label
      : first.label + " · " + count + (count === 1 ? " thread" : " threads");

  return h.div
    .class("sidebar-undo")
    .attr("role", "status")
    .children(
      h.span(
        title,
        m.receipts.some((r) => r.stopped) &&
          h.small("Stopped PR watches stay off."),
      ),
      Button(h, {
        label: "Undo",
        disabled: m.busy || (!discarded && !m.online),
        onClick: Msg.Shortcut({ command: "undoSidebar" }),
      }),
      h.kbd(formatKey(m.mac, m.keys.undoSidebar)),
    );
}

export function groupPicker(h: H, m: Model) {
  const names = Array.from(new Set(openGroups(m.data.runs).values()));

  if (!names.length) return;

  return h.div.class("group-picker").children(
    names.map((name) =>
      Button(h, {
        label: name,
        accessibleLabel: "Choose group " + name,
        selected: m.group === name,
        onClick: set("group", name),
      }),
    ),
  );
}

export function groupPanel(h: H, m: Model) {
  const heading = groups(m).find((g) => g.key === m.heading);
  const selected = new Set(m.marked);
  const rows = m.data.runs.filter((r) => !r.archived && selected.has(r.id));

  if (
    !rows.length ||
    selected.size !== rows.length ||
    (m.heading &&
      (!heading ||
        heading.rows.length !== rows.length ||
        heading.rows.some((r) => !selected.has(r.id))))
  )
    return h.p(
      "These threads changed. Reopen the menu to review the latest group.",
    );
  const open = rows.filter((r) => !r.organization?.settled);
  const sleeping = open.filter((r) => r.triage?.snooze);
  const awake = open.filter((r) => !r.triage?.snooze && r.status !== "waiting");
  const idle = open.filter((r) => !active(r));
  const settled = rows.filter((r) => r.organization?.settled);
  const group = heading?.group ?? "";

  const members = group
    ? m.data.runs.filter((r) => !r.archived && groupKey(r) === group)
    : [];

  const unpinAll = heading?.section === "Pinned";

  const pinned = (unpinAll ? members : open).filter(
    (r) => r.organization?.pinned,
  );

  const unpinned = open.filter((r) => !r.organization?.pinned);
  const name = m.group.trim();
  const blocked = m.busy || !m.online;

  if (m.modal === "Snooze selection")
    return awake.length
      ? snoozePanel(h, m, awake[0], awake)
      : h.p("No eligible threads remain.");

  function button(
    label: string,
    items: readonly Run[],
    change: SidebarChange,
    disabled = false,
  ) {
    if (!items.length) return;

    const action = Action.cases.Sidebar.make({
      targets: items.map(target),
      change,
    });

    return Button(h, {
      label: label + " (" + items.length + ")",
      disabled: blocked || disabled,
      onClick: send(action),
    });
  }

  const ops = SidebarChange.cases;
  const noun = heading ? "group" : "selection";

  return h.div(
    h.strong(
      heading?.title ??
        (rows.length === 1 ? rows[0].title : rows.length + " selected threads"),
    ),
    h.p(
      "Counts show eligible threads. Running threads and pending approvals stay open.",
    ),
    Actions(h).children(
      (heading || rows.length === 1) && moveControls(h, m, rows[0], heading),
      button("Pin " + noun, unpinned, ops.Pin.make({ pinned: true })),
      !unpinAll &&
        button("Unpin " + noun, pinned, ops.Pin.make({ pinned: false })),
      button("Settle " + noun, idle, ops.Settle.make({ settled: true })),
      button("Reopen " + noun, settled, ops.Settle.make({ settled: false })),
      !!awake.length &&
        Button(h, {
          label: "Snooze " + noun + " (" + awake.length + ")",
          disabled: blocked,
          onClick: set("modal", "Snooze selection"),
        }),
      button("Wake " + noun, sleeping, ops.Snooze.make({ until: 0 })),
      !heading && rows.length === 1 && freshButton(h, rows[0]),
      !heading && rows.length === 1 && moveButton(h, rows[0]),
      readActions(h, m, rows, true),
      !heading &&
        button(
          "Archive selection",
          rows.filter((r) => !active(r)),
          ops.Archive.make({}),
        ),
    ),
    heading
      ? h.div(
          h.h4("Start a thread"),
          Actions(h).children(
            workspaces(m.data)
              .filter((p) => members.some((r) => r.project === p.id))
              .map((p) =>
                Button(h, {
                  label: "New thread in group · " + p.name,
                  icon: "Plus",
                  onClick: Msg.New({ id: p.id, group }),
                  disabled: blocked,
                }),
              ),
          ),
          h.h4("Across all projects"),
          h.p(
            "Rename and ungroup include every unarchived member. Unpin also includes snoozed members and preserves their wake times.",
          ),
          TextInput(h, "group", "Group name", m.group),
          Actions(h).children(
            button(
              "Rename group",
              members,
              ops.Rename.make({ group, name }),
              !name || name === heading.name,
            ),
            unpinAll &&
              button("Unpin group", pinned, ops.UnpinAll.make({ group })),
            button("Ungroup", members, ops.Ungroup.make({ group })),
          ),
        )
      : h.div(
          h.h4("Add or move to group"),
          TextInput(h, "group", "Group name", m.group),
          groupPicker(h, m),
          Actions(h).children(
            button(
              "Save group",
              rows.filter((r) => r.organization?.group !== name),
              ops.Move.make({ name }),
              !name,
            ),
            button(
              "Remove from group",
              rows.filter((r) => !!groupKey(r)),
              ops.Move.make({ name: "" }),
            ),
          ),
        ),
  );
}
