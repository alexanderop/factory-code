import type { Run } from "./contracts.ts";
import { groupKey, type OrderSection } from "./sidebar.ts";
import { watching } from "./watches.ts";

export function section(r: Run, working = true) {
  if (r.organization?.settled) return "Settled";

  if (r.triage?.snooze) return "Snoozed";

  if (r.organization?.pinned) return "Pinned";

  if (!working || groupKey(r) || r.status === "waiting") return "Active";

  return r.status === "running" || watching(r).length ? "Working" : "Active";
}

export function groupOrder(rows: readonly Run[]) {
  return rows.length && groupKey(rows[0])
    ? Math.min(...rows.map((r) => r.grouping?.order ?? r.created))
    : Infinity;
}

// A fresh independent thread goes first. A new group member goes last.
// Unpositioned peers keep their original activity or join order.
export function rowOrder(section: OrderSection, groupId: string) {
  function rank(r: Run) {
    const pos = r.sidebarPosition;

    if (pos?.section === section && pos.groupId === groupId) return pos.rank;

    return groupId ? Infinity : -Infinity;
  }

  return (a: Run, b: Run) =>
    rank(a) - rank(b) ||
    (groupId
      ? (a.grouping?.joined ?? a.created) - (b.grouping?.joined ?? b.created)
      : b.updated - a.updated);
}
