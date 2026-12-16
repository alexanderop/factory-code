import type { Run } from "../../shared/contracts.ts";
import {
  markable,
  visit,
  type Attention,
  type Visit,
} from "../../shared/attention.ts";

function kind(status: Run["status"]): Attention["kind"] {
  if (
    status === "completed" ||
    status === "waiting" ||
    status === "failed" ||
    status === "interrupted"
  )
    return status;

  return "idle";
}

// Only a transition creates a new event. Stage logs, review data, changes
// to the queue and edits to the sidebar can all change a thread in place.
export function trackActivity(
  run: Run,
  prior:
    | Readonly<{
        status: Run["status"];
        attention: Run["attention"];
        triage: Run["triage"];
      }>
    | undefined,
  count: number,
): Run {
  const prev = prior?.attention;
  const phase = kind(run.status);
  const oldSleep = prior?.triage?.snooze;

  const question = run.questions?.findLast(
    (q) => q.position >= count && q.stageInput !== "optional",
  );

  if (question && !run.archived)
    return {
      ...run,
      attention: {
        key: question.key,
        revision: 0,
        kind: "question",
        quiet: false,
        read: false,
      },
    };

  if (
    prev?.kind === "question" &&
    run.questions?.some((q) => q.key === prev.key) &&
    prior?.status === "running" &&
    (run.status === "completed" || run.execution?.phase === "input")
  )
    return { ...run, attention: prev };

  const timer =
    !!oldSleep?.until &&
    run.triage?.woke === oldSleep.until &&
    !run.triage.snooze &&
    run.status === prior?.status &&
    run.status !== "running" &&
    !run.archived &&
    !run.organization?.settled;

  const gate =
    run.status === "waiting"
      ? run.entries.findLastIndex((e) => e.kind === "gate")
      : -1;

  const newGate = gate >= count;
  const transition = prior && (prior.status !== run.status || newGate);

  const quiet =
    !!oldSleep ||
    (prior?.status === "running" &&
      !!prev?.quiet &&
      prior.attention?.kind === "idle");

  if (timer || transition) {
    const waiting =
      phase === "waiting" || phase === "failed" || phase === "interrupted";

    return {
      ...run,
      attention: {
        kind: timer ? "wake" : phase,
        key: crypto.randomUUID(),
        revision: 0,
        read: !timer && (phase === "idle" || run.archived),
        quiet: !waiting && (timer || quiet),
      },
    };
  }

  if (!prior)
    return {
      ...run,
      attention: {
        key: crypto.randomUUID(),
        kind: phase,
        revision: 0,
        read: true,
        quiet: false,
      },
    };

  const editing =
    run.attention &&
    run.attention.key === (prev?.key ?? "") &&
    run.attention.revision === (prev?.revision ?? 0) + 1;

  if (editing) return run;

  if (
    prev?.kind === "question" &&
    !run.questions?.some((q) => q.key === prev.key)
  )
    return {
      ...run,
      attention: {
        key: crypto.randomUUID(),
        revision: 0,
        kind: phase,
        quiet: false,
        read: true,
      },
    };

  if (!prev) return run;

  if (
    run.status === "running" &&
    run.entries.length > count &&
    run.entries.slice(count).some((e) => e.kind === "request")
  )
    return { ...run, attention: { ...prev, quiet: false } };

  if (
    run.status === "running" &&
    oldSleep &&
    !run.triage?.snooze &&
    run.entries.length > count
  )
    return { ...run, attention: { ...prev, quiet: true } };

  return { ...run, attention: prev };
}

export function markVisit(run: Run, expected: Visit, read: boolean) {
  const current = visit(run);

  if (
    run.archived ||
    current.key !== expected.key ||
    current.revision !== expected.revision ||
    (!read && !markable(run))
  )
    return;

  if ((run.attention?.read ?? true) === read) return;

  return {
    ...run,
    attention: {
      key: current.key,
      revision: current.revision + 1,
      read,
      quiet: run.attention?.quiet ?? false,
      kind: run.attention?.kind ?? kind(run.status),
    },
  };
}
