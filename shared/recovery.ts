import { Schema as S } from "effect";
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
  ]),
  recoveries: S.Int,
  accounts: S.String,
  point: S.NullOr(S.Struct({ head: S.String, tree: S.String })),
  pid: S.optionalKey(S.Int),
  approval: S.optionalKey(S.Boolean),
  continuing: S.optionalKey(S.Boolean),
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

  return cursor;
}
