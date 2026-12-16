import type { Run, Stage, Worker } from "../../shared/contracts.ts";
import { currentTurn } from "../../shared/factoryRun.ts";

// Only built-in stages with a closed set of outcomes opt into this protocol.
// Every outcome still has to resolve to an edge in the pinned blueprint.
const outcomes = new Map<string, Readonly<Record<string, string>>>([
  [
    "contract",
    {
      baseline_passed: "build",
      approval_required: "approve",
      missing_baseline: "blocked",
    },
  ],
  [
    "reproduce",
    {
      reproduced_local: "build",
      approval_required: "approve",
      design_needed: "feature",
      unconfirmed: "blocked",
    },
  ],
  [
    "feature",
    {
      public_api: "approve",
      significant: "approve",
      internal_low_risk: "build",
      unresolved: "blocked",
    },
  ],
  ["verify", { passed: "review", rework: "build", blocked: "blocked" }],
  ["review", { passed: "deliver", rework: "build", blocked: "blocked" }],
  ["baseline", { measured: "build", inconclusive: "blocked" }],
  ["small", { verified: "end", needs_design: "feature", blocked: "blocked" }],
]);

function choices(step: Stage) {
  if (step.id === "intake")
    return Object.fromEntries(step.edges.map((edge) => [edge.to, edge.to]));

  return outcomes.get(step.id);
}

export function stageGuidance(run: Run, step: Stage) {
  if (!run.factory.builtIn) return "";
  const routes = choices(step);

  if (!routes) return "";

  return [
    "Give evidence first. Emit exactly one control line at the end, never in the evidence. Use the exact format PSTACK_OUTCOME=<value>. Choose one value from " +
      Object.keys(routes).join(", ") +
      ".",
    routes.approval_required &&
      "Use approval_required for a requested approval, an exception to the original scope or any public API change.",
    step.id === "intake" &&
      step.edges.map((e) => e.to + " = " + e.when).join("\n"),
  ]
    .filter(Boolean)
    .join("\n");
}

// A marker is control data only on its own final line. Never choose between
// conflicting instructions or include protocol metadata in a saved report.
export function stageReport(run: Run, step: Stage, text: string) {
  if (!run.factory.builtIn) return { text };
  const routes = choices(step);
  const markers = [...text.matchAll(/PSTACK_OUTCOME\s*=\s*([\w-]+)/g)];
  const last = /(?:^|\n)PSTACK_OUTCOME=([a-z_]+)$/.exec(text.trimEnd());

  const body = text
    .replace(/(?:\(`?)?PSTACK_OUTCOME\s*=\s*[\w-]+(?:`?\))?/g, "")
    .trim();

  if (!body)
    return {
      error:
        "The " +
        step.label +
        " worker returned a routing instruction without evidence. Retry this stage to collect evidence.",
    };

  if (!routes) return { text: body };

  if (
    markers.length > 1 &&
    (new Set(markers.map((m) => m[1])).size > 1 ||
      (text.match(/^\s*PSTACK_OUTCOME=/gm)?.length ?? 0) > 1)
  ) {
    if (step.id === "feature")
      return { text: body + "\n\nConflicting outcomes require plan review." };

    return {
      error:
        "Conflicting routing instructions from " +
        step.label +
        ". Retry this stage for one supported outcome.",
    };
  }

  if (!last || !Object.hasOwn(routes, last[1])) return { text: body };
  const target = routes[last[1]];

  if (!step.edges.some((e) => e.to === target)) return { text: body };

  return { text: body, outcome: last[1] };
}

// A written clarification leaves a possible scope exception unresolved.
// The next design step must make assumptions explicit.
function writtenReply(run: Run, stage: string) {
  return currentTurn(run).some(
    (e) =>
      e.stage === stage &&
      e.stageAnswer?.decisions?.some(
        (d) => !d.choices.length || d.text || d.files.length,
      ),
  );
}

export function reviewingReplies(run: Run) {
  if (!run.factory.builtIn) return false;

  if (run.stage === "approve")
    return ["intake", "contract", "feature", "approve"].some((stage) =>
      writtenReply(run, stage),
    );

  return (
    (run.stage === "contract" || run.stage === "feature") &&
    writtenReply(run, run.stage)
  );
}

export function questionGuidance(run: Run) {
  if (reviewingReplies(run))
    return "The user has replied. This stage is now preparing a human review. Do not ask more questions or use question tools. State what is settled, show each remaining assumption and its consequences, and propose the smallest safe plan for approval. Never claim unresolved tradeoffs are confirmed. If no viable plan exists, report the blocker.";

  return "Use ask_user only for unresolved decisions. Group related questions. Set decisionKey to a stable lowercase identifier. For required input, stop after asking, report what is pending and leave dependent work untouched. Optional suggestions expire when this stage ends.";
}

export function gateQuestion(run: Run, step: Stage) {
  const turn = currentTurn(run);

  if (
    run.factory.builtIn &&
    step.id === "approve" &&
    turn.some((e) => e.stage === "contract") &&
    (writtenReply(run, "contract") || writtenReply(run, "intake"))
  )
    return "Approve the proposed behavior contract, including any exceptions to the original requirements?";

  return step.gate?.question ?? "";
}

// Reuse the runner's before/after tree check on stages with a read-only contract.
export function stageWorker(run: Run, worker: Worker): Worker {
  if (
    !run.factory.builtIn ||
    (worker.role !== "foreman" &&
      ![
        "intake",
        "investigation",
        "forensics",
        "plan",
        "feature",
        "approve",
        "confirm",
        "review",
        "deliver",
        "blocked",
      ].includes(run.stage))
  )
    return worker;

  return {
    ...worker,
    hooks: [
      ...(worker.hooks ?? []),
      {
        path: "pstack",
        scope: "worker",
        strict: true,
        afterPass: [],
        afterWorker: [{ name: "Read-only " + run.stage, allowOnly: [] }],
      },
    ],
  };
}

export function stageRoute(run: Run, step: Stage | undefined) {
  if (!step || !run.factory.builtIn) return;
  const turn = currentTurn(run);
  const last = turn.findLast((e) => e.kind === "result" && e.stage === step.id);
  const target = last?.outcome && choices(step)?.[last.outcome];

  if (!target) {
    if (step.id === "feature" && last)
      return step.edges.findIndex((e) => e.to === "approve");

    return;
  }

  const index = step.edges.findIndex((e) => e.to === target);

  return index < 0 ? undefined : index;
}

// A fallback report cannot establish that a feature is safe to build without approval.
export function applyRoutePolicy(
  run: Run,
  step: Stage | undefined,
  index: number,
) {
  if (!run.factory.builtIn || !step || step.edges[index]?.to !== "build")
    return index;

  const report = currentTurn(run).findLast(
    (e) => e.kind === "result" && e.stage === step.id,
  );

  if (
    (step.id === "feature" && report?.outcome !== "internal_low_risk") ||
    ((step.id === "contract" || step.id === "feature") &&
      (writtenReply(run, step.id) || writtenReply(run, "intake")))
  ) {
    return step.edges.findIndex((e) => e.to === "approve");
  }

  return index;
}
