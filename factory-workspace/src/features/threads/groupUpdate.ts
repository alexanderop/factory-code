import { projectChoices } from "../projects/choices.ts";
import { openMove } from "./relocation.ts";
import { planDrop, sweep } from "./ordering.ts";
import { Workspace } from "../../app/definition.ts";
import { SaveSidebar, Request } from "../../app/ports.ts";
import { groups, pageSize } from "./organization.ts";
import { visibleRuns } from "../shortcuts/shortcuts.ts";

export const groupUpdates = {
  OpenMove: Workspace.update("OpenMove", ($, { id, project, folder }) =>
    openMove($.model, id, project, folder),
  ),
  SidebarTime: Workspace.update("SidebarTime", ($, { now }) =>
    $.evolve({ sidebarNow: now }),
  ),
  Fold: Workspace.update("Fold", ($, { key, collapsed }) => {
    const folded = { ...$.model.folded, [key]: collapsed };

    return $.evolve({ marked: [], anchor: "" }).run(
      SaveSidebar.make({ folded, layout: $.model.layout }),
    );
  }),
  Layout: Workspace.update("Layout", ($, { layout }) => {
    const m = $.model;

    const filter =
      m.filter === "Working" && (layout.projects || !layout.working)
        ? "Threads"
        : m.filter;

    return $.evolve({ layout, filter, marked: [], anchor: "" }).run(
      SaveSidebar.make({ folded: m.folded, layout }),
    );
  }),
  SidebarSaved: Workspace.update(
    "SidebarSaved",
    ($, { error, folded, pinnedProjects }) => {
      const m = $.model;

      if (!pinnedProjects) return $.evolve({ error: error || m.error, folded });
      const layout = { ...m.layout, pinnedProjects };

      // Keep keyboard selection on the same project when its pin moves it.
      const active =
        m.modal === "New thread in" && projectChoices(m)[m.pickerIndex];

      return $.evolve({
        folded,
        layout,
        pickerIndex: active
          ? projectChoices({ ...m, layout }).findIndex(
              (p) => p.id === active.id,
            )
          : m.pickerIndex,
      });
    },
  ),
  ShowMore: Workspace.update("ShowMore", ($, { key }) => {
    const limits = $.model.limits;

    return $.evolve({
      limits: { ...limits, [key]: (limits[key] ?? pageSize) + pageSize },
    });
  }),
  UndoExpired: Workspace.update("UndoExpired", ($, { token }) =>
    $.evolve({
      discards: $.model.discards.filter((r) => r.token !== token),
      receipts: $.model.receipts.filter((r) => r.token !== token),
    }),
  ),
  Mark: Workspace.update("Mark", ($, { id, range }) => {
    const m = $.model;

    if (!id) return $.evolve({ marked: [], anchor: "" });

    const ids = visibleRuns(m)
      .filter((r) => !r.archived)
      .map((r) => r.id);

    const from = ids.indexOf(m.anchor || m.thread);
    const to = ids.indexOf(id);

    if (to < 0) return m;

    if (range && from >= 0)
      return $.evolve({
        marked: ids.slice(Math.min(from, to), Math.max(from, to) + 1),
        anchor: ids[from],
      });

    const marked = m.marked.includes(id)
      ? m.marked.filter((i) => i !== id)
      : [...m.marked, id];

    return $.evolve({ marked, anchor: id });
  }),
  OpenGroup: Workspace.update("OpenGroup", ($, { id, heading }) => {
    const m = $.model;
    const group = groups(m).find((g) => g.key === heading);
    const ids = id && !m.marked.includes(id) ? [id] : m.marked;
    const marked = group ? group.rows.map((r) => r.id) : ids;

    if (group?.project || !marked.length || m.filter === "Archived") return m;

    return $.evolve({
      marked,
      heading,
      group: group?.name ?? "",
      modal: group ? "Group actions" : "Organize threads",
      error: "",
      sleepDuration: "",
      sleepTime: "",
    });
  }),
  WindowWidth: Workspace.update("WindowWidth", ($, { width }) =>
    $.evolve({ viewport: width, sidebarPreview: null }),
  ),
  ResizeSidebar: Workspace.update("ResizeSidebar", ($, { width, commit }) => {
    if (!commit) return $.evolve({ sidebarPreview: width });

    if (width === 0) return $.evolve({ sidebarPreview: null, side: false });
    const layout = { ...$.model.layout, width: width ?? 0 };

    return $.evolve({ layout, sidebarPreview: null, side: true }).run(
      SaveSidebar.make({ layout, folded: $.model.folded }),
    );
  }),
  ArrangeMode: Workspace.update("ArrangeMode", ($) =>
    $.evolve({
      arranging: !$.model.arranging,
      modal: "",
      marked: [],
      heading: "",
      anchor: "",
      filter: "Threads",
      side: true,
    }),
  ),
  Sweep: Workspace.update("Sweep", ($, { ids, action }) => {
    const m = $.model;

    if (m.busy || !m.online || m.modal || m.filter === "Archived") return m;
    const change = sweep(m, action, ids);

    if (!change) return m;

    return $.evolve({ busy: true, error: "" }).run(
      Request.make({ action: change }),
    );
  }),
  DropGroup: Workspace.update("DropGroup", ($, drop) => {
    const m = $.model;
    const lists = groups(m);
    const group = lists.find((g) => g.key === drop.heading);

    if (m.busy || m.modal || !m.online || m.filter === "Archived") return m;

    if (group?.project) {
      if (drop.source || (m.marked.includes(drop.id) && m.marked.length > 1))
        return m;

      return openMove(m, drop.id, group.project);
    }

    const action = planDrop(m, drop, lists);

    if (!action) return m;

    return $.evolve({ busy: true, error: "" }).run(Request.make({ action }));
  }),
};
