import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";
import { PullRef } from "./pulls.ts";

export const WatchSnapshot = S.Struct({
  head: S.String,
  state: S.Literals(["open", "merged", "closed"]),
  conflict: S.NullOr(S.Boolean),
  queued: S.Boolean,
  pending: S.Int,
  requiredPassed: S.Boolean,
  allPassed: S.Boolean,
  failures: S.Array(S.String),
  finished: S.Array(S.String),
  events: S.optionalKey(S.Array(S.String)),
  remarks: S.Array(S.String),
});

export type WatchSnapshot = typeof WatchSnapshot.Type;

export const Watch = S.Struct({
  ...PullRef.fields,
  token: S.String,
  snapshot: S.NullOr(WatchSnapshot),
  checked: S.Number,
  errors: S.Int,
  commentTurns: S.Int,
  pending: S.Array(S.String),
  stopped: S.String,
});

export type Watch = typeof Watch.Type;

export const WatchRequest = {
  id: S.String,
  pull: PullRef,
  token: S.String,
  mode: S.Literals(["start", "check", "stop"]),
};

export function watching(run: Run) {
  return (run.watches ?? []).filter((w) => !w.stopped || w.pending.length);
}

export function canWatch(run: Run) {
  return (
    !run.sideChat &&
    !run.missing &&
    !run.archived &&
    !run.cloud &&
    !run.remote &&
    !run.design &&
    !run.organization?.settled &&
    run.provider !== "example"
  );
}
