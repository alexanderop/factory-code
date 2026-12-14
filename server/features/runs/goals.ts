import {
  canGoal,
  goalCommand,
  workingGoal,
  type ThreadGoal,
  type GoalProgress,
} from "../../../shared/goals.ts";
import type { Run, Action } from "../../../shared/contracts.ts";
import { threadIds } from "../../../shared/context.ts";
import { append, entry } from "./events.ts";

export function checkObjective(prompt: string, provider: string) {
  const command = goalCommand(prompt);

  if (!command) return;

  if (command.kind !== "set")
    throw Error("Use goal controls in the current thread.");

  if (provider !== "codex" && provider !== "claude-code")
    throw Error("Choose a direct Codex or Claude Code agent for a goal.");

  if (command.objective.length > 4000)
    throw Error("Keep the goal within 4,000 characters.");

  return command.objective;
}

export function beginGoal(run: Run): Run {
  const turn = run.entries.findLastIndex((e) => e.kind === "request");
  const latest = run.entries[turn];

  if (!latest || latest.watchTurn || latest.compactRequest) return run;
  const provider = run.provider;
  const objective = checkObjective(latest.text, provider);

  if (objective) {
    if (!canGoal(run) || (provider !== "codex" && provider !== "claude-code"))
      throw Error("Choose a direct agent thread for a goal.");

    const goal: ThreadGoal = {
      provider,
      objective,
      turn,
      token: crypto.randomUUID(),
      status: "active",
      checks: 0,
      tokens: 0,
      seconds: 0,
      lastCheck: "",
    };

    return { ...run, goal };
  }

  const goal = run.goal;

  if (goal?.status !== "active") return run;

  if (goal.turn === turn) return run;

  if (goal.provider === "claude-code" && provider === goal.provider)
    return { ...run, goal: { ...goal, turn } };

  return pauseGoal(run);
}

export function pauseGoal(run: Run, stop = false): Run {
  const goal = run.goal;

  if (goal?.status !== "active" || (stop && goal.provider === "claude-code"))
    return run;

  return { ...run, goal: { ...goal, status: "paused" } };
}

export function reportGoal(run: Run, progress: GoalProgress): Run {
  if (
    !run.goal ||
    run.status !== "running" ||
    run.goal.turn !== run.entries.findLastIndex((e) => e.kind === "request")
  )
    return run;

  return {
    ...run,
    updated: Math.max(Date.now(), run.updated + 1),
    goal: { ...run.goal, ...progress },
  };
}

export function canResume(run: Run, token: string) {
  const goal = run.goal;

  return (
    canGoal(run) &&
    goal?.token === token &&
    goal.provider === "codex" &&
    goal.status !== "complete" &&
    goal.status !== "active"
  );
}

export function resumeGoal(run: Run, token: string): Run {
  if (!run.goal || !canResume(run, token) || run.provider !== "codex")
    throw Error("The goal changed. Review it before resuming.");

  const nextToken = crypto.randomUUID();

  return {
    ...run,
    nativeSession:
      run.nativeSession?.goalToken === token
        ? { ...run.nativeSession, goalToken: nextToken }
        : null,
    goal: {
      ...run.goal,
      turn: run.entries.length - 1,
      token: nextToken,
      status: "active",
    },
  };
}

export function changeGoal(
  run: Run,
  action: Extract<Action, { _tag: "Goal" }>,
  providers: readonly string[],
  stop: (run: Run) => Run,
) {
  const command = goalCommand(action.prompt);
  const goal = run.goal;

  if (
    !command ||
    command.kind === "show" ||
    !canGoal(run) ||
    run.remote ||
    run.status === "waiting" ||
    (goal?.token ?? "") !== action.token ||
    run.entries.findLastIndex((e) => e.kind === "request") !== action.turn
  )
    throw Error("The conversation changed. Review its current goal.");

  if (command.kind !== "set" && !goal) throw Error("No goal is set.");

  if (
    (command.kind === "pause" || command.kind === "resume") &&
    goal?.provider !== "codex"
  )
    throw Error("Stop Claude or clear its goal instead.");

  if (command.kind === "pause" && goal?.status !== "active")
    throw Error("This goal is no longer active.");

  if (command.kind === "resume" && !canResume(run, action.token))
    throw Error("Choose an unfinished paused or blocked goal.");
  const start = command.kind === "set" || command.kind === "resume";
  const interrupt = run.status === "running" && (start || !!workingGoal(run));

  if (!start) {
    const current = interrupt ? stop(run) : run;

    const changed =
      command.kind === "clear"
        ? { ...current, goal: null }
        : pauseGoal(current);

    return {
      start,
      interrupt,
      next: append(
        changed,
        entry(
          "",
          "log",
          command.kind === "clear" ? "Goal cleared." : "Goal paused.",
        ),
        interrupt ? { status: "cancelled" } : {},
      ),
    };
  }

  if (command.kind === "set" && (!interrupt || threadIds(action.prompt).length))
    throw Error("Submit the new goal from the composer.");
  const provider = run.provider;

  if (
    (provider !== "codex" && provider !== "claude-code") ||
    !providers.includes(provider) ||
    (command.kind === "resume" && provider !== goal?.provider)
  )
    throw Error("Choose the original goal provider before resuming.");

  if (command.kind === "set") checkObjective(action.prompt, provider);

  const next = append(
    interrupt ? stop(run) : run,
    entry(
      "",
      "request",
      command.kind === "resume" ? "Resume the existing goal." : action.prompt,
    ),
    { status: "running", stage: "", rewindDraft: null },
  );

  return {
    start,
    interrupt,
    next: command.kind === "resume" ? resumeGoal(next, action.token) : next,
  };
}
