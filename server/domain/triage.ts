import { blocked } from "../../shared/factoryRun.ts";
import { ungrouped, type Run } from "../../shared/contracts.ts";
import {
  awake,
  day,
  type ThreadSettings,
  type Triage,
} from "../../shared/triage.ts";
import { watching } from "../../shared/watches.ts";
import { linkedPulls } from "../../shared/linkedPulls.ts";

export function resumeThread(run: Run, now = Date.now()): Run {
  return {
    ...run,
    organization: { ...(run.organization ?? ungrouped), settled: false },
    triage: {
      ...(run.triage ?? awake),
      resumed: now,
      reason: "",
      snooze: null,
    },
  };
}

function wake(run: Run, now: number): Run {
  return {
    ...run,
    triage: { ...(run.triage ?? awake), snooze: null, woke: now },
  };
}

export function snooze(
  run: Run,
  until: number | null,
  after: number,
  now = Date.now(),
) {
  if (until === 0) return wake(run, now);

  if (
    run.archived ||
    run.organization?.settled ||
    run.status === "waiting" ||
    run.questions?.length
  )
    throw Error("Choose an open thread without a pending approval.");

  if (after !== run.entries.length)
    throw Error("New activity arrived. Review it before snoozing.");

  if (
    until !== null &&
    (!Number.isSafeInteger(until) || until <= now || until > 8640000000000000)
  )
    throw Error("Choose a future wake time.");

  return {
    ...run,
    triage: {
      ...(run.triage ?? awake),
      snooze: { until, after, running: run.status === "running" },
    },
  };
}

// All local, hosted and remote writes pass through this boundary. A log
// update alone must not wake a thread or consume an approval version.
export function wakeOnActivity(run: Run, now = Date.now()): Run {
  // Keep unanswered question labels for local draft recovery.
  // These snapshots never become live callbacks or actionable questions.
  const interrupted =
    !run.archived && (run.status === "failed" || run.status === "interrupted");

  const stopped = !run.archived && run.status === "cancelled";

  if (stopped && run.questions?.some((q) => q.blocking && !q.factoryStage)) {
    run = {
      ...run,
      interruptedQuestions: run.questions.filter(
        (q) => q.blocking && !q.factoryStage,
      ),
    };
  }

  if (!stopped && !interrupted && run.interruptedQuestions) {
    const { interruptedQuestions: _expired, ...active } = run;
    run = active;
  }

  if (
    (run.archived || (run.status !== "running" && run.status !== "waiting")) &&
    run.questions?.some((q) => q.stageInput)
  )
    run = {
      ...run,
      questions: run.questions.filter((q) => !q.stageInput),
      ...(interrupted
        ? {
            interruptedQuestions: run.questions.filter(
              (q) => q.stageInput === "required",
            ),
          }
        : undefined),
    };

  if (
    (run.status !== "running" || run.archived) &&
    run.questions?.some((q) => q.blocking)
  )
    run = {
      ...run,
      questions: run.questions.filter((q) =>
        q.factoryStage ? run.status === "waiting" : !q.blocking,
      ),
    };
  const sleep = run.triage?.snooze;

  if (!sleep) return run;

  const message = run.entries
    .slice(sleep.after)
    .some((e) =>
      ["gate", "error", "result", "request", "answer"].includes(e.kind),
    );

  return message ||
    !!run.questions?.length ||
    run.archived ||
    run.organization?.settled ||
    run.status === "waiting" ||
    (sleep.running && run.status !== "running")
    ? wake(run, now)
    : run;
}

export function canSettle(run: Run) {
  return (
    !run.archived &&
    !run.organization?.settled &&
    !run.organization?.pinned &&
    !run.triage?.never &&
    run.status !== "running" &&
    run.status !== "waiting" &&
    !run.sideChat &&
    !run.questions?.length &&
    !run.pendingMerge &&
    !run.queue?.items.length &&
    !watching(run).length
  );
}

export function settle(run: Run, reason: Triage["reason"]): Run {
  return {
    ...run,
    sidebarPosition: null,
    organization: { ...(run.organization ?? ungrouped), settled: true },
    triage: { ...(run.triage ?? awake), reason, snooze: null },
  };
}

export function onTimer(
  run: Run,
  settings: ThreadSettings,
  now: number,
  busy: boolean,
) {
  const until = run.triage?.snooze?.until;
  const current = until && until <= now ? wake(run, until) : run;

  if (
    busy ||
    blocked(current) ||
    !settings.days ||
    current.triage?.snooze ||
    !canSettle(current)
  )
    return current;

  const last = Math.max(
    current.updated,
    current.created,
    current.triage?.resumed ?? 0,
    current.triage?.woke ?? 0,
  );

  if (
    now - last < settings.days * day ||
    (settings.keepPulls && linkedPulls(current).length)
  )
    return current;

  return settle(current, "inactive");
}
