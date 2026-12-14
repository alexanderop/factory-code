import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";

export const Merge = S.Struct({
  token: S.String,
  source: S.String,
  title: S.String,
  through: S.Int,
  text: S.String,
});

export function mergePoint(r: Run) {
  if (
    r.remote ||
    !r.origin ||
    r.origin.reply === null ||
    !canBranch(r) ||
    (r.status !== "completed" && r.status !== "waiting")
  )
    return -1;
  const last = r.entries.findLastIndex((e) => e.kind === "result");

  return last > r.origin.reply ? last : -1;
}

export const Origin = S.Struct({
  thread: S.String,
  title: S.String,
  reply: S.NullOr(S.Int),
  root: S.String,
});

export const branchRequest = {
  id: S.String,
  reply: S.NullOr(S.Int),
  expected: S.String,
  title: S.String,
};

export function canBranch(run: Run) {
  return (
    !run.sideChat &&
    (!run.remote || !!run.paired?.workspace) &&
    !run.cloud &&
    !run.archived &&
    !run.missing &&
    run.provider !== "example"
  );
}

// Subsequent activity may append events while the user is choosing a reply.
// Only the location and the selected event have to stay the same.
export function branchPoint(run: Run, reply: number | null) {
  return JSON.stringify([
    run.id,
    run.project,
    run.cwd,
    run.workspaceVersion,
    run.branch,
    run.folder,
    reply,
    reply === null ? null : run.entries[reply]?.time,
  ]);
}

export function sameWorkspace(a: Run, b: Run) {
  return (
    !a.remote && !a.cloud && !b.remote && !b.cloud && !!a.cwd && a.cwd === b.cwd
  );
}

export function occupant(
  runs: readonly Run[],
  run: Run,
  publishing?: ReadonlySet<string>,
  agent = false,
) {
  return runs.find(
    (other) =>
      other.id !== run.id &&
      sameWorkspace(other, run) &&
      (!agent ||
        publishing?.has(other.id) ||
        (other.sideChat?.parent ?? other.id) !==
          (run.sideChat?.parent ?? run.id)) &&
      (other.status === "running" ||
        other.status === "waiting" ||
        publishing?.has(other.id)),
  );
}
