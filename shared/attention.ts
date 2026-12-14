import { Schema as S } from "effect";
import type { Run, State } from "./contracts.ts";

export const Attention = S.Struct({
  key: S.String,
  revision: S.Int,
  read: S.Boolean,
  quiet: S.Boolean,
  kind: S.Literals([
    "idle",
    "question",
    "completed",
    "failed",
    "waiting",
    "interrupted",
    "wake",
  ]),
});

export type Attention = typeof Attention.Type;

export const Visit = S.Struct({ id: S.String, key: S.String, revision: S.Int });

export type Visit = typeof Visit.Type;

export function visit(run: Run): Visit {
  return {
    id: run.id,
    key: run.attention?.key ?? "",
    revision: run.attention?.revision ?? 0,
  };
}

export function markable(run: Run) {
  return (
    !run.archived && (run.status === "completed" || run.status === "failed")
  );
}

export function unread(run: Run) {
  return (
    !run.archived &&
    !run.triage?.snooze &&
    !!run.attention &&
    !run.attention.read &&
    (markable(run) || run.attention.kind === "wake")
  );
}

export function needsReview(run: Run, approvals?: State["approvals"]) {
  return (
    !run.archived &&
    !run.triage?.snooze &&
    (!!approvals?.some((job) => job.id === run.id) ||
      !!run.questions?.length ||
      run.status === "waiting" ||
      unread(run) ||
      (run.status === "interrupted" && run.attention?.read === false))
  );
}
