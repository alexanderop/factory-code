import { arrange } from "../../domain/arrange.ts";
import { cascadeSideChats } from "./sideChats.ts";
import { membership } from "../../domain/groups.ts";
import { Schema as S } from "effect";
import {
  Action,
  Organization,
  ungrouped,
  type Run,
} from "../../../shared/contracts.ts";
import {
  Grouping,
  SidebarPosition,
  groupKey,
  openGroups,
  SidebarChange,
  target,
  type Receipt,
} from "../../../shared/sidebar.ts";
import { awake, Triage } from "../../../shared/triage.ts";
import { watching } from "../../../shared/watches.ts";
import { resumeThread, snooze, wakeOnActivity } from "../../domain/triage.ts";
import type { Store } from "../../ports.ts";
import { forget } from "./watch.ts";

export const isSidebar = Action.isAnyOf([
  "Organize",
  "Snooze",
  "Archive",
  "Sidebar",
  "UndoSidebar",
]);

type Operation = Extract<
  Action,
  { _tag: "Organize" | "Snooze" | "Archive" | "Sidebar" | "UndoSidebar" }
>;

function organize(
  run: Run,
  organization: NonNullable<Run["organization"]>,
  now: number,
): Run {
  if (organization.settled && ["running", "waiting"].includes(run.status))
    throw Error("Finish the run before settling it.");

  if (organization.pinned && organization.settled)
    throw Error("Reopen the thread before pinning it.");

  const base = organization.settled
    ? forget(run)
    : run.organization?.settled
      ? resumeThread(run, now)
      : run;

  return {
    ...base,
    organization,
    sidebarPosition:
      !!run.organization?.pinned !== organization.pinned || organization.settled
        ? null
        : (base.sidebarPosition ?? null),
  };
}

function archive(run: Run, value: boolean, now: number) {
  if (["running", "waiting"].includes(run.status))
    throw Error("Stop the run before archiving.");

  const base = value
    ? forget(run)
    : run.archived && !run.organization?.settled
      ? resumeThread(run, now)
      : run;

  return { ...base, archived: value, archivedAt: value ? now : 0 };
}

function groupName(input: string) {
  const name = input.trim();

  if (name.length > 64 || /[\r\n]/.test(name))
    throw Error("Choose a group name of up to 64 characters.");

  return name;
}

function batch(
  runs: readonly Run[],
  action: Extract<Action, { _tag: "Sidebar" }>,
  now: number,
) {
  const { targets, change } = action;
  const ids = new Map(runs.map((r) => [r.id, r]));
  const selected = new Set(targets.map((t) => t.id));

  if (!targets.length || targets.length !== selected.size)
    throw Error("Select distinct threads.");

  const before = targets.map((t) => {
    const run = ids.get(t.id);

    if (!run || run.sideChat || run.archived || target(run).stamp !== t.stamp)
      throw Error("Threads changed. Review the selection and try again.");

    return run;
  });

  if ("group" in change) {
    const members = runs.filter(
      (r) =>
        !r.archived &&
        groupKey(r) === change.group &&
        (!SidebarChange.guards.UnpinAll(change) || r.organization?.pinned),
    );

    if (
      !change.group ||
      members.length !== selected.size ||
      members.some((r) => !selected.has(r.id))
    )
      throw Error("Group membership changed. Open the group again.");
  }

  function apply(label: string, fn: (run: Run, index: number) => Run) {
    return { before, after: before.map(fn), label };
  }

  function pin(pinned: boolean) {
    return apply(pinned ? "Pinned" : "Unpinned", (r) =>
      organize(
        r,
        { ...(r.organization ?? ungrouped), pinned, settled: false },
        now,
      ),
    );
  }

  return SidebarChange.match(change, {
    Arrange: (move) => arrange(runs, before, move, now),
    Move: ({ name }) =>
      apply(
        name.trim() ? "Grouped" : "Removed from group",
        membership(runs, groupName(name), now),
      ),
    Rename: ({ group, name }) => {
      const title = groupName(name);

      if (!title) throw Error("Enter a group name.");

      if (
        Array.from(openGroups(runs)).some(
          ([key, value]) => key !== group && value === title,
        )
      )
        throw Error("An open group already has that name.");

      return apply("Renamed group", (r) => ({
        ...r,
        organization: { ...(r.organization ?? ungrouped), group: title },
        grouping: r.grouping ?? {
          id: group,
          joined: r.created,
          order: r.created,
        },
      }));
    },
    Ungroup: () => apply("Ungrouped", membership(runs, "", now)),
    UnpinAll: () => pin(false),
    Pin: ({ pinned }) => pin(pinned),
    Settle: ({ settled }) =>
      apply(settled ? "Settled" : "Reopened", (r) =>
        organize(
          r,
          { ...(r.organization ?? ungrouped), settled, pinned: false },
          now,
        ),
      ),
    Snooze: ({ until }) =>
      apply(until === 0 ? "Woke" : "Snoozed", (r, i) =>
        snooze(r, until, targets[i].after, now),
      ),
    Archive: () => apply("Archived", (r) => archive(r, true, now)),
  });
}

function edits(
  store: Store,
  action: Exclude<Operation, { _tag: "UndoSidebar" }>,
  now: number,
) {
  if (Action.guards.Sidebar(action))
    return batch(store.state().runs, action, now);
  const r = store.get(action.id);

  if (
    r.sideChat &&
    (!Action.guards.Archive(action) || store.get(r.sideChat.parent).archived)
  )
    throw Error("Manage side chats from their parent.");

  const one = (label: string, next: Run) => ({
    label,
    before: [r],
    after: [next],
  });

  if (Action.guards.Snooze(action))
    return one(
      action.until === 0 ? "Woke" : "Snoozed",
      snooze(r, action.until, action.after, now),
    );

  if (Action.guards.Archive(action))
    return one(
      action.value ? "Archived" : "Restored",
      archive(r, action.value, now),
    );
  const group = groupName(action.organization.group);
  const prev = r.organization ?? ungrouped;
  const next = organize(r, { ...action.organization, group: prev.group }, now);

  if (group !== prev.group)
    return one(
      group ? "Grouped" : "Removed from group",
      membership(store.state().runs, group, now)(next, 0),
    );

  if (prev.settled !== action.organization.settled)
    return one(prev.settled ? "Reopened" : "Settled", next);

  return one(action.organization.pinned ? "Pinned" : "Unpinned", next);
}

// Undo owns sidebar metadata only. Never roll back later transcript, file,
// queue or provider changes, and never restart an agent watch implicitly.
function snapshot(r: Run) {
  return {
    organization: r.organization ?? ungrouped,
    grouping: r.grouping ?? null,
    sidebarPosition: r.sidebarPosition ?? null,
    triage: r.triage ?? awake,
    archived: r.archived,
    archivedAt: r.archivedAt ?? 0,
  };
}

const sameSnapshot = S.toEquivalence(
  S.Struct({
    organization: Organization,
    grouping: S.NullOr(Grouping),
    sidebarPosition: S.NullOr(SidebarPosition),
    triage: Triage,
    archived: S.Boolean,
    archivedAt: S.Number,
  }),
);

function inverse(prev: Run, next: Run) {
  return {
    id: prev.id,
    version: next.sidebarVersion,
    updated: next.updated,
    prior: snapshot(prev),
    expected: snapshot(next),
  };
}

type SidebarResult = { id: string; receipt?: Receipt };

export function sidebarService(
  store: Store,
  clock = Date.now,
  interrupt?: (id: string) => void,
) {
  const history = new Map<
    string,
    { expires: number; changes: ReturnType<typeof inverse>[] }
  >();

  function undo(tokens: readonly string[], now: number) {
    const restored = new Map<string, Run>();

    if (!tokens.length) throw Error("Nothing to undo.");

    for (const token of tokens) {
      const record = history.get(token);

      if (!record || record.expires <= now)
        throw Error("The undo period has ended.");

      for (const item of record.changes) {
        const current = store.get(item.id);

        if (
          restored.has(item.id) ||
          current.sidebarVersion !== item.version ||
          (current.sideChat && store.get(current.sideChat.parent).archived) ||
          !sameSnapshot(snapshot(current), item.expected) ||
          (current.updated !== item.updated &&
            (item.prior.triage.snooze ||
              item.prior.organization.settled ||
              item.prior.archived))
        )
          throw Error("Thread changed since this action. Nothing was undone.");
        restored.set(item.id, {
          ...current,
          ...item.prior,
          sidebarVersion: crypto.randomUUID(),
        });
      }
    }

    const names = new Map<string, string>();

    for (const run of store.state().runs) {
      const next = restored.get(run.id) ?? run;
      const key = groupKey(next);

      if (!key || next.archived) continue;
      const name = next.organization?.group ?? "";

      if (names.has(key) && names.get(key) !== name)
        throw Error("Group changed since this action. Nothing was undone.");
      names.set(key, name);
    }

    store.saveAll(
      cascadeSideChats(
        store.state().runs,
        Array.from(restored.values()),
        interrupt,
      ),
    );

    for (const token of tokens) history.delete(token);

    return { id: "" };
  }

  return (action: Operation): SidebarResult => {
    const now = clock();

    for (const [key, record] of history)
      if (record.expires <= now) history.delete(key);

    if (Action.guards.UndoSidebar(action)) return undo(action.tokens, now);
    const { before, after, label } = edits(store, action, now);

    const rows = after.map((r) =>
      wakeOnActivity({ ...r, sidebarVersion: crypto.randomUUID() }, now),
    );

    store.saveAll(cascadeSideChats(store.state().runs, rows, interrupt));
    const token = crypto.randomUUID();
    const expires = now + 5000;

    const stopped = before.some(
      (r, i) => watching(r).length && !watching(rows[i]).length,
    );

    history.set(token, {
      expires,
      changes: before.map((r, i) => inverse(r, rows[i])),
    });

    return {
      id: Action.guards.Archive(action) ? "" : rows[0].id,
      receipt: {
        token,
        expires,
        label,
        count: Action.guards.Sidebar(action)
          ? action.targets.length
          : rows.length,
        stopped,
        ids: rows.map((r) => r.id),
      },
    };
  };
}
