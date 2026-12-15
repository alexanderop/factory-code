import {
  currentCursor,
  recoveryDefaults,
  type Cursor,
} from "../../../shared/recovery.ts";
import { currentTurn, maxFactorySteps } from "../../../shared/factoryRun.ts";
import type { Run, State } from "../../../shared/contracts.ts";
import type { Execution } from "../../ports.ts";
import { append, entry } from "./events.ts";
import { pauseQueue } from "./queue.ts";

export type Resume =
  false | "input" | "worker" | "route" | "selected" | "continue" | "ready";

export const continuation =
  "This is a continuation after a server restart. Inspect prior activity and the workspace before continuing the original task. A previous command may have completed or may still be running. Never repeat a state-changing action unless you have verified it did not happen and is no longer running. If uncertain, stop and ask the user.";

// Recovery never checks out an earlier tree. Compare evidence, leaving all edits in place.
export function evidence(run: Run, workers: Execution) {
  try {
    const point = run.folder
      ? workers.folderStamp?.(run)
      : workers.snapshot?.(run);

    return point ? { head: point.head, tree: point.tree } : null;
  } catch {
    return null;
  }
}

export function checkpoint(
  run: Run,
  phase: Cursor["phase"],
  workers: Execution,
  continuing = false,
): Run {
  if (
    run.design ||
    run.provider === "example" ||
    run.factory.sketchcastRunner ||
    run.remote ||
    run.cloud
  )
    return run;
  const previous = currentCursor(run);
  const request = run.entries.findLastIndex((e) => e.kind === "request");

  if (request < 0 || run.entries[request].compactRequest)
    return { ...run, execution: null };
  const before = run.checkpoints?.at(-1);

  const fresh =
    phase === "ready" &&
    !previous &&
    before?.index === request &&
    before.before;

  const reuse =
    phase === "worker" ||
    phase === "routing" ||
    (previous?.receipt &&
      (phase === "result" || phase === "selected" || phase === "gate"));

  let accounts = previous?.accounts;

  if (accounts === undefined) {
    try {
      accounts = workers.accountStamp?.(run) ?? "default";
    } catch {
      accounts = "";
    }
  }

  return {
    ...run,
    execution: {
      request,
      position: run.entries.length - 1,
      phase,
      recoveries: previous?.recoveries ?? 0,
      accounts,
      point:
        fresh ||
        (reuse && previous?.phase !== "setup" && previous?.point) ||
        evidence(run, workers),
      continuing,
    },
  };
}

function reason(run: Run, state: State, workers: Execution) {
  const cursor = currentCursor(run);
  const prefs = state.threadSettings.recovery ?? recoveryDefaults;

  if (
    !cursor ||
    run.evaluation ||
    run.design ||
    run.provider === "example" ||
    run.factory.sketchcastRunner ||
    cursor.phase === "setup" ||
    cursor.phase === "gate"
  )
    return "No safe execution checkpoint is available.";

  if (
    run.archived ||
    run.organization?.settled ||
    run.triage?.snooze ||
    run.missing
  )
    return "This thread is inactive or its workspace is missing.";

  if (
    run.permission === "full" ||
    run.permission === "auto" ||
    run.permission === "edits" ||
    (state.managedModes &&
      !state.managedModes.includes(run.permission ?? "standard"))
  )
    return "Review the agent permission mode.";

  if (!cursor.receipt && (cursor.approval || run.questions?.length))
    return "An agent was waiting for input or permission, or may have acted on a reply.";

  if (run.goal?.status === "active" && !prefs.goals)
    return "Goal recovery is disabled.";
  const parent = run.delegation?.parent ?? run.sideChat?.parent;

  if (
    parent &&
    (!prefs.delegates ||
      !state.runs.some(
        (p) =>
          p.id === parent &&
          !p.archived &&
          !p.organization?.settled &&
          p.status !== "cancelled",
      ))
  )
    return "Check the parent thread before continuing.";

  if (!(run.factory.path ? prefs.factories : prefs.conversations))
    return "Automatic recovery is disabled.";

  if (cursor.recoveries >= prefs.limit)
    return "Automatic recovery limit reached.";

  if (run.entries[cursor.request].threadAccess?.length)
    return "Review the temporary thread access grant.";

  if (currentTurn(run).some((e) => e.hookStatus === "denied"))
    return "A worker hook denied changes.";

  if (
    !cursor.receipt &&
    (cursor.phase === "worker" || cursor.phase === "routing")
  ) {
    if (
      currentTurn(run).filter((e) => e.kind === "running").length >=
      maxFactorySteps
    )
      return "Worker attempt limit reached.";

    if (
      run.entries
        .slice(cursor.position)
        .some(
          (e) =>
            (e.tool && e.tool.kind !== "search") ||
            e.kind === "steer" ||
            e.pull,
        )
    )
      return "Check the interrupted operation for external changes.";
  }

  return checkpointProblem(run, cursor, state, workers);
}

export function checkpointProblem(
  run: Run,
  cursor: Cursor,
  state: State,
  workers: Execution,
) {
  if (workers.available && !workers.available(run))
    return "Workspace folder unavailable.";

  if (
    !cursor.accounts ||
    cursor.accounts !== (workers.accountStamp?.(run) ?? "default")
  )
    return "The provider account changed.";

  const required =
    run.provider === "factory"
      ? run.factory.workers.map((w) => w.provider)
      : [run.provider];

  if (required.some((provider) => !state.providers.includes(provider)))
    return "A required provider is unavailable.";
  const actual = evidence(run, workers);

  if (
    !cursor.point ||
    !actual ||
    cursor.point.head !== actual.head ||
    cursor.point.tree !== actual.tree
  )
    return "The workspace changed or could not be verified.";
}

export function checkpointResume(cursor: Cursor): Resume {
  switch (cursor.phase) {
    case "input":
      return "input";
    case "worker":
      return "continue";
    case "selected":
      return "selected";
    case "ready":
      return "ready";
    case "routing":
    case "result":
    case "approved":
      return "route";
    default:
      throw Error("No execution checkpoint to resume.");
  }
}

export function recover(
  run: Run,
  state: State,
  workers: Execution,
  launch: (run: Run, resume: Resume) => string,
  save: (run: Run) => void,
  now: number,
  capacity: boolean,
) {
  const cursor = currentCursor(run);
  const checks = cursor?.deferred?.checks ?? 0;

  if (cursor?.deferred && cursor.deferred.until > now) return "pending";

  if (cursor) {
    // Defer only checks, never a provider call. The same deadlines survive
    // repeated restarts and Stop can cancel a waiting recovery.
    const alive =
      !cursor.receipt && cursor.pid && workers.processAlive?.(cursor.pid);

    const delay = [2000, 8000, 30000][checks];

    if (alive && !delay)
      return "The prior provider process may still be running.";

    if (alive || !capacity) {
      const deferred = {
        until: now + (alive ? delay : 2000),
        checks: alive ? checks + 1 : checks,
      };

      const waiting = { ...run, execution: { ...cursor, deferred } };

      if (!cursor.deferred)
        save(
          append(
            waiting,
            entry(
              run.stage,
              "log",
              alive
                ? "Waiting for the previous provider to exit before recovery."
                : "Waiting for a recovery slot.",
            ),
          ),
        );
      else if (alive) save(waiting);

      return "pending";
    }
  }

  const problem = reason(run, state, workers);

  if (problem || !cursor) return problem ?? "Missing checkpoint.";

  const { deferred: _deferred, ...saved } = cursor;
  const resume = checkpointResume(cursor);
  const recoveries = cursor.recoveries + 1;
  const settings = state.threadSettings.recovery ?? recoveryDefaults;

  const next = append(
    settings.queues ? run : pauseQueue(run),
    entry(
      run.stage,
      "log",
      "Recovered after server restart · " +
        recoveries +
        " of " +
        settings.limit +
        " · " +
        (resume === "continue" && !cursor.receipt
          ? "Continuing interrupted agent"
          : "Resuming saved workflow"),
    ),
    {
      execution: { ...saved, recoveries },
      nativeSession: run.nativeSession
        ? { ...run.nativeSession, interrupted: true }
        : null,
    },
  );

  launch(next, resume);

  return "";
}
