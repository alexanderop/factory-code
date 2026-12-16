import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";
import { LocalProvider } from "./models.ts";

export const GoalProgress = S.Struct({
  status: S.Literals([
    "active",
    "complete",
    "ended",
    "paused",
    "blocked",
    "budgetLimited",
    "usageLimited",
  ]),
  checks: S.Int,
  lastCheck: S.String,
  tokens: S.Int,
  seconds: S.Int,
});

export type GoalProgress = typeof GoalProgress.Type;

export const ThreadGoal = S.Struct({
  ...GoalProgress.fields,
  token: S.String,
  objective: S.String.check(S.isMaxLength(4000)),
  provider: LocalProvider,
  turn: S.Int,
});

export type ThreadGoal = typeof ThreadGoal.Type;

export function goalCommand(prompt: string) {
  const match = /^\/goal(?:\s+([\s\S]*))?$/i.exec(prompt.trim());

  if (!match) return;
  const objective = match[1] ?? "";

  switch (objective.toLowerCase()) {
    case "":
      return { kind: "show" as const };
    case "pause":
      return { kind: "pause" as const };
    case "resume":
      return { kind: "resume" as const };
    case "clear":
      return { kind: "clear" as const };
    default:
      return { kind: "set" as const, objective };
  }
}

export function canGoal(run: Run) {
  return (
    !run.archived &&
    !run.design &&
    !run.cloud &&
    !run.missing &&
    !run.pendingMerge &&
    run.provider !== "example" &&
    (!run.remote || (!!run.paired?.goals && run.remote.interactive))
  );
}

export function workingGoal(run: Run) {
  const goal = run.goal;

  return goal?.status === "active" &&
    run.status === "running" &&
    goal.turn === run.entries.findLastIndex((e) => e.kind === "request")
    ? goal
    : undefined;
}

export function goalAction(run: Run, prompt: string) {
  return {
    id: run.id,
    prompt,
    token: run.goal?.token ?? "",
    turn: run.entries.findLastIndex((e) => e.kind === "request"),
  };
}
