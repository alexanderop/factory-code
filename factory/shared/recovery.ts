import { Schema as S } from "effect";
import { Handoff, SessionState } from "./activity.ts";
import type { Run } from "./contracts.ts";

export const RecoverySettings = S.Struct({
  conversations: S.Boolean,
  factories: S.Boolean,
  delegates: S.Boolean,
  queues: S.Boolean,
  goals: S.Boolean,
  limit: S.Int.check(S.isBetween({ minimum: 0, maximum: 3 })),
});

export type RecoverySettings = typeof RecoverySettings.Type;

export const recoveryDefaults: RecoverySettings = {
  conversations: true,
  factories: true,
  delegates: true,
  queues: false,
  goals: false,
  limit: 3,
};

// This cursor is committed with the event it describes. A stage name alone
// cannot distinguish a second visit, a saved route, or a pending decision.
export const Cursor = S.Struct({
  request: S.Int,
  position: S.Int,
  phase: S.Literals([
    "setup",
    "ready",
    "worker",
    "routing",
    "selected",
    "result",
    "approved",
    "gate",
    "input",
  ]),
  recoveries: S.Int,
  accounts: S.String,
  point: S.NullOr(S.Struct({ head: S.String, tree: S.String })),
  pid: S.optionalKey(S.Int),
  deferred: S.optionalKey(S.Struct({ until: S.Int, checks: S.Int })),
  approval: S.optionalKey(S.Boolean),
  continuing: S.optionalKey(S.Boolean),
  receipt: S.optionalKey(
    S.Struct({
      text: S.String,
      handoff: S.optionalKey(Handoff),
      session: S.optionalKey(SessionState),
    }),
  ),
});

export type Cursor = typeof Cursor.Type;

export function currentCursor(run: Run) {
  const cursor = run.execution;

  if (
    !cursor ||
    cursor.request !== run.entries.findLastIndex((e) => e.kind === "request") ||
    cursor.request < 0 ||
    cursor.position < cursor.request ||
    cursor.position >= run.entries.length
  )
    return;

  const event = run.entries[cursor.position];

  if (
    (cursor.phase === "worker" && event.kind !== "running") ||
    (cursor.phase === "routing" && event.factoryOperation !== "route") ||
    (cursor.phase === "selected" && !event.decision) ||
    (cursor.phase === "approved" && event.kind !== "answer") ||
    (cursor.phase === "result" && event.kind !== "result") ||
    (cursor.receipt && cursor.phase !== "worker" && cursor.phase !== "routing")
  )
    return;

  return cursor;
}
