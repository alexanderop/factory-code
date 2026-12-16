import type { Run, QueuedTurn, State } from "./contracts.ts";
import { threadIds } from "./context.ts";

export function activeControl(state: State, run: Run) {
  return run.status === "running" &&
    !run.archived &&
    (!run.remote || run.remote.interactive) &&
    !run.cloud &&
    !run.missing
    ? state.steering?.[run.id]
    : undefined;
}

export function steerable(run: Run, turn: Omit<QueuedTurn, "id">) {
  return (
    run.provider === turn.provider &&
    run.model === turn.model &&
    (run.speed ?? "") === (turn.speed ?? "") &&
    (run.effort ?? "") === (turn.effort ?? "") &&
    !turn.prompt.trimStart().startsWith("/") &&
    !turn.threadAccess?.length &&
    !threadIds(turn.prompt).length
  );
}
