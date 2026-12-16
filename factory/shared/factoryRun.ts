import { needsAnswer } from "./questions.ts";
import { currentCursor } from "./recovery.ts";
import type { Entry, Factory, Run, Stage } from "./contracts.ts";

// A blocked report ends execution successfully but leaves the user's task open.
export function blocked(
  run: Pick<Run, "status"> & Partial<Pick<Run, "stage" | "factory">>,
) {
  return (
    run.status === "completed" &&
    !!run.factory?.builtIn &&
    run.stage === "blocked"
  );
}

// Persistence records process state. All activity surfaces use the same
// user-visible phase, including input received before an invocation exits.
export function visibleStatus(run: Run, permissionPending = false) {
  if (permissionPending || needsAnswer(run)) return "waiting";

  return blocked(run) ? "blocked" : run.status;
}

export const maxFactorySteps = 32;

export function currentTurn(run: Run) {
  const start = run.entries.findLastIndex((e) => e.kind === "request");

  return start < 0 ? [] : run.entries.slice(start);
}

// Only a recorded, unfinished invocation can be repeated. Never infer a
// checkpoint from run.stage alone (it also identifies the last result).
export function retryTarget(run: Run) {
  if (
    !run.factory.path ||
    run.remote ||
    run.cloud ||
    run.paired ||
    run.folder ||
    run.archived ||
    run.missing ||
    run.design ||
    run.provider === "example" ||
    (run.status !== "failed" && run.status !== "interrupted")
  )
    return;
  const turn = currentTurn(run);

  // A retry would turn an edit denied by the hook into its new baseline.
  if (
    !turn.length ||
    turn[0].compactRequest ||
    turn.some((e) => e.hookStatus === "denied")
  )
    return;

  const cursor = currentCursor(run);

  if (
    run.status === "interrupted" &&
    cursor &&
    (cursor.phase === "ready" ||
      cursor.phase === "result" ||
      cursor.phase === "selected" ||
      cursor.phase === "approved" ||
      cursor.receipt)
  ) {
    return {
      kind: "checkpoint" as const,
      label:
        run.factory.steps.find((s) => s.id === run.stage)?.label ?? "Start",
    };
  }

  const last = turn.findLast(
    (e) =>
      e.factoryOperation ||
      e.kind === "result" ||
      e.kind === "route" ||
      e.kind === "gate" ||
      e.kind === "answer" ||
      e.kind === "running",
  );

  if (!last?.factoryOperation || last.stage !== run.stage) return;
  const step = run.factory.steps.find((s) => s.id === run.stage);

  if (last.factoryOperation === "route") {
    const edges = run.stage ? step?.edges : run.factory.start;

    if (edges?.some((e) => e.when))
      return { kind: "route" as const, label: step?.label ?? "Start" };
  } else if (
    step &&
    turn.filter((e) => e.kind === "running").length < maxFactorySteps
  ) {
    return { kind: "worker" as const, label: step.label };
  }
}

export function nextStep(f: Factory, step: Stage) {
  if (step.edges.some((edge) => edge.when))
    return f.builtIn
      ? step.id === "intake"
        ? "Choose a playbook from your request"
        : "Check the stage result"
      : "Foreman selects a route";
  const target = step.edges[0]?.to;

  return f.steps.find((s) => s.id === target)?.label ?? "Finish run";
}

export interface Visit {
  start: Entry;
  result?: Entry;
  gate?: Entry;
  answer?: Entry;
  route?: Entry;
  error?: Entry;
}

// Keep repeat visits separate so a previous pass cannot satisfy a new gate.
export function factoryProgress(factory: Factory, run?: Run) {
  // Keep the original error in storage when a saved runner report
  // subsequently identifies it as a request for clarification.
  const turn = run
    ? currentTurn(run).filter(
        (e, i, entries) =>
          e.kind !== "error" || !entries[i + 1]?.factoryQuestions,
      )
    : [];

  const visits = new Map<string, Visit[]>();
  const trail: Visit[] = [];
  let routing = false;
  const decisions: Entry[] = [];

  for (const event of turn) {
    if (event.kind === "running") {
      const row = { start: event };
      const list = visits.get(event.stage) ?? [];
      list.push(row);
      visits.set(event.stage, list);
      trail.push(row);
      routing = false;
    }

    if (event.factoryOperation === "route") routing = true;

    if (event.kind === "route") {
      decisions.push(event);
      routing = false;
    }

    const last = visits.get(event.stage)?.at(-1);

    if (!last) continue;

    switch (event.kind) {
      case "result":
        last.result = event;
        break;
      case "gate":
        last.gate = event;
        break;
      case "answer":
        last.answer = event;
        break;
      case "route":
        last.route = event;
        break;
      case "error":
        if (!last.result) last.error = event;
        break;
    }
  }

  const stage = factory.steps.find((s) => s.id === run?.stage);
  const plan = turn.findLast((e) => e.factoryPlan)?.factoryPlan;
  const gates = factory.steps.filter((s) => s.gate).length;
  const completed = trail.filter((v) => v.result).length;
  const active = run?.status === "running" || run?.status === "waiting";
  const failed = run?.status === "failed" || run?.status === "interrupted";

  const status = (step: Stage) => {
    const last = visits.get(step.id)?.at(-1);

    if (run && blocked(run) && run.stage === step.id) return "blocked";

    if (last?.result) return "completed";

    if (
      last &&
      run &&
      stage === step &&
      !routing &&
      (failed || active || run.status === "cancelled")
    )
      return run.status === "waiting" ? "pending" : run.status;

    return run?.status === "completed" ? "skipped" : "pending";
  };

  return {
    turn,
    visits,
    trail,
    decisions,
    stage,
    plan,
    routing,
    status,
    gates,
    completed,
  };
}
