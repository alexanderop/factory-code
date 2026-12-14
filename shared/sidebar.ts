import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";

export const Grouping = S.Struct({
  id: S.String,
  joined: S.Number,
  order: S.Number,
});

export const SidebarTarget = S.Struct({
  id: S.String,
  stamp: S.String,
  after: S.Int,
});

export type SidebarTarget = typeof SidebarTarget.Type;

export const OrderSection = S.Literals(["Active", "Pinned"]);

export type OrderSection = typeof OrderSection.Type;

export const SidebarPosition = S.Struct({
  section: OrderSection,
  groupId: S.String,
  rank: S.Int,
});

export const SidebarChange = S.TaggedUnion({
  Arrange: {
    section: OrderSection,
    into: S.String,
    anchor: S.NullOr(SidebarTarget),
    after: S.Boolean,
    heading: S.Boolean,
  },
  Move: { name: S.String },
  Rename: { group: S.String, name: S.String },
  Ungroup: { group: S.String },
  UnpinAll: { group: S.String },
  Pin: { pinned: S.Boolean },
  Settle: { settled: S.Boolean },
  Snooze: { until: S.NullOr(S.Int) },
  Archive: {},
});

export type SidebarChange = typeof SidebarChange.Type;

export const Receipt = S.Struct({
  token: S.String,
  ids: S.Array(S.String),
  label: S.String,
  count: S.Int,
  expires: S.Number,
  stopped: S.Boolean,
});

export type Receipt = typeof Receipt.Type;

export function groupKey(run: Run) {
  const name = run.organization?.group;

  return name ? (run.grouping?.id ?? "legacy:" + name) : "";
}

export function target(run: Run): SidebarTarget {
  return {
    id: run.id,
    stamp: JSON.stringify([
      run.sidebarVersion,
      run.sidebarPosition,
      run.status === "running",
      run.archived,
      run.organization?.settled,
      run.organization?.pinned,
      groupKey(run),
      run.triage?.snooze?.until,
      !!run.triage?.snooze,
    ]),
    after: run.entries.length,
  };
}

export function openGroups(runs: readonly Run[]) {
  const result = new Map<string, string>();

  for (const run of runs) {
    if (!run.archived && !run.organization?.settled && run.organization?.group)
      result.set(groupKey(run), run.organization.group);
  }

  return result;
}
