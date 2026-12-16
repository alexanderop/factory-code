import { ungrouped, type Run } from "../../shared/contracts.ts";
import { groupKey, target, type SidebarChange } from "../../shared/sidebar.ts";
import { groupOrder, rowOrder, section } from "../../shared/order.ts";
import { membership } from "./groups.ts";
import { resumeThread, snooze } from "./triage.ts";

type Move = Extract<SidebarChange, { _tag: "Arrange" }>;

function stale(): never {
  throw Error("The sidebar changed. Check the destination and try again.");
}

function insert<T>(
  peers: T[],
  items: T[],
  anchor: T | undefined,
  after: boolean,
) {
  const offset =
    anchor === undefined
      ? after
        ? peers.length
        : 0
      : peers.indexOf(anchor) + Number(after);

  if (anchor !== undefined && !peers.includes(anchor)) stale();
  peers.splice(offset, 0, ...items);

  return peers;
}

// A group heading has one place across sections. Moving it doesn't change
// membership, including members hidden by a project filter or snoozed.
function headings(
  runs: readonly Run[],
  moving: readonly Run[],
  move: Move,
  anchor: Run | undefined,
) {
  const source = groupKey(moving[0]);
  const buckets = new Map<string, Run[]>();

  for (const row of runs) {
    const key = groupKey(row);

    if (!key) continue;
    const rows = buckets.get(key) ?? [];
    rows.push(row);
    buckets.set(key, rows);
  }

  if (
    !source ||
    !anchor ||
    !move.into ||
    source === move.into ||
    moving.some((r) => groupKey(r) !== source || section(r) !== move.section)
  )
    stale();

  const ids = new Set(moving.map((r) => r.id));

  if (
    buckets
      .get(source)
      ?.some((r) => section(r) === move.section && !ids.has(r.id))
  )
    stale();

  const keys = Array.from(buckets.keys())
    .filter((id) => id !== source)
    .sort((a, b) => groupOrder(buckets.get(a)!) - groupOrder(buckets.get(b)!));

  const order = insert(keys, [source], move.into, move.after);
  const changes = new Map<string, Run>();

  for (const [rank, key] of order.entries()) {
    for (const run of buckets.get(key)!) {
      if (run.grouping?.order === rank && !ids.has(run.id)) continue;
      changes.set(run.id, {
        ...run,
        grouping: {
          id: key,
          order: rank,
          joined: run.grouping?.joined ?? run.created,
        },
      });
    }
  }

  return changes;
}

function place(
  runs: readonly Run[],
  moving: readonly Run[],
  move: Move,
  anchor: Run | undefined,
  now: number,
) {
  const { section: dest, into } = move;
  const ids = new Set(moving.map((r) => r.id));

  const group =
    into && runs.find((r) => groupKey(r) === into && section(r) === dest);

  if (into && !group) stale();

  const join = membership(
    runs,
    group ? group.organization!.group : "",
    now,
    into,
  );

  const changes = new Map<string, Run>();
  const ordered: Run[] = [];

  for (const [index, run] of moving.entries()) {
    const source = section(run, false);

    // Waking, reopening and pinning are each part of the one undoable drop.
    let base: Run;

    if (source === "Settled") base = resumeThread(run, now);
    else if (source === "Snoozed")
      base = snooze(run, 0, run.entries.length, now);
    else base = join(run, index);

    const next = {
      ...base,
      organization: {
        ...(base.organization ?? ungrouped),
        pinned: dest === "Pinned",
        settled: false,
      },
      sidebarPosition: null,
    };

    changes.set(run.id, next);

    if (groupKey(next) === into) ordered.push(next);
  }

  if (!ordered.length) return changes;

  // Include hidden peers so a filtered drag can't duplicate positions.
  const peers = runs
    .filter(
      (r) =>
        !ids.has(r.id) && section(r, false) === dest && groupKey(r) === into,
    )
    .sort(rowOrder(dest, into));

  const result = insert(peers, ordered, anchor, move.after);

  for (const [rank, r] of result.entries()) {
    const pos = r.sidebarPosition;

    if (pos?.section === dest && pos.groupId === into && pos.rank === rank)
      continue;
    changes.set(r.id, {
      ...r,
      sidebarPosition: { section: dest, groupId: into, rank },
    });
  }

  return changes;
}

export function arrange(
  all: readonly Run[],
  moving: readonly Run[],
  move: Move,
  now: number,
) {
  const runs = all.filter((r) => !r.archived && !r.sideChat);

  const anchor = move.anchor
    ? runs.find((r) => r.id === move.anchor?.id)
    : undefined;

  if (
    move.anchor &&
    (!anchor ||
      target(anchor).stamp !== move.anchor.stamp ||
      moving.some((r) => r.id === anchor.id) ||
      section(anchor, false) !== move.section ||
      groupKey(anchor) !== move.into)
  )
    stale();

  const changes = move.heading
    ? headings(runs, moving, move, anchor)
    : place(runs, moving, move, anchor, now);

  const byId = new Map(runs.map((r) => [r.id, r]));
  const before = Array.from(changes.keys(), (id) => byId.get(id)!);
  const after = Array.from(changes.values());

  return { before, after, label: move.heading ? "Moved group" : "Moved" };
}
