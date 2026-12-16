import { Schema as S } from "effect";

const short = S.String.check(S.isMaxLength(200));
const text = S.String.check(S.isMaxLength(32000));
const slug = short.check(S.isPattern(/^[a-z0-9][a-z0-9-]*$/));

export const Examples = S.Struct({
  file: short.check(
    S.isPattern(
      /^(?:[a-zA-Z0-9_@-][a-zA-Z0-9_@.-]*\/)*[a-zA-Z0-9_@-][a-zA-Z0-9_@.-]*\.(?:m?[jt]s)$/,
    ),
  ),
  export: short.check(S.isPattern(/^[a-zA-Z_$][a-zA-Z0-9_$]*$/)),
  cases: S.Array(S.Struct({ args: S.Array(S.Json), expected: S.Json })).check(
    S.isMinLength(1),
    S.isMaxLength(12),
  ),
}).check(
  S.makeFilter(
    (v) =>
      JSON.stringify(v).length <= 12000 ||
      "Keep examples below 12,000 characters.",
  ),
);

export type Examples = typeof Examples.Type;

export const EvalModel = S.Struct({
  provider: S.Literals(["codex", "claude-code"]),
  model: short.check(S.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,99}$/)),
});

export type EvalModel = typeof EvalModel.Type;

export const modelLabel = (choice: EvalModel) =>
  choice.provider + " / " + choice.model;

export const OfflinePolicy = S.Struct({
  agentsFile: S.Boolean,
  seconds: S.Literals([30, 90, 180]),
  temperature: S.Literals([0, 0.2, 0.7]),
});

export type OfflinePolicy = typeof OfflinePolicy.Type;

export const noAgent = "No agent";

export const SandboxCatalog = S.Struct({
  problem: S.String,
  models: S.Array(S.Struct({ id: short, name: short })),
});

export type SandboxCatalog = typeof SandboxCatalog.Type;

export const ExampleResult = S.Struct({ passed: S.Boolean, actual: S.String });

export type ExampleResult = typeof ExampleResult.Type;

export const BenchmarkTask = S.Struct({
  id: slug,
  title: S.String,
  prompt: S.String,
  criteria: S.String,
  base: S.String,
  examples: S.optionalKey(Examples),
});

export type BenchmarkTask = typeof BenchmarkTask.Type;

export const Variant = S.Struct({
  name: S.String,
  description: S.String,
  localId: S.optionalKey(S.String),
  model: S.optionalKey(EvalModel),
});

export type Variant = typeof Variant.Type;

export const Suite = S.Struct({
  id: slug,
  name: S.String,
  description: S.String,
  tasks: S.Array(BenchmarkTask),
  variants: S.Array(Variant),
  scorer: S.String,
  rubric: S.String,
  threshold: S.Number,
  problem: S.String,
});

export type Suite = typeof Suite.Type;

export const Trial = S.Struct({
  task: S.String,
  variant: S.String,
  repetition: S.Int,
  status: S.Literals([
    "Queued",
    "Running",
    "Waiting",
    "Scoring",
    "Passed",
    "Failed",
    "Unscored",
    "Error",
    "Cancelled",
    "Simulated",
  ]),
  thread: S.optionalKey(S.String),
  checks: S.optionalKey(S.Array(ExampleResult)),
  reason: S.String,
  label: S.optionalKey(S.String),
  score: S.optionalKey(S.Number),
  cost: S.optionalKey(S.Number),
  judgeCost: S.optionalKey(S.Number),
  seconds: S.optionalKey(S.Number),
  trace: S.Array(S.String),
  patch: S.optionalKey(S.String),
  shipped: S.optionalKey(S.Boolean),
});

export type Trial = typeof Trial.Type;

export const Evaluation = S.Struct({
  id: S.String,
  project: S.String,
  created: S.Number,
  suite: Suite,
  revision: S.String,
  source: S.Literals([
    "History",
    "Live",
    "Simulation",
    "Calibration",
    "Sandbox",
  ]),
  trials: S.Array(Trial),
  sandbox: S.optionalKey(OfflinePolicy),
  omitSkills: S.optionalKey(S.Boolean),
});

export type Evaluation = typeof Evaluation.Type;

export const Catalog = S.Struct({
  revision: S.String,
  suites: S.Array(Suite),
  runs: S.Array(Evaluation),
  issues: S.Array(S.String),
  sketchcast: S.Boolean,
  blocked: S.String,
  judge: S.String,
  sandbox: S.optionalKey(SandboxCatalog),
  active: S.String,
  head: S.String,
});

export type Catalog = typeof Catalog.Type;

export const EvalAction = S.TaggedUnion({
  List: {},
  Calibrate: { suite: slug, revision: short },
  EditExamples: {
    suite: slug,
    task: slug,
    revision: short,
    examples: Examples,
  },
  Sandbox: {
    suite: slug,
    revision: short,
    tasks: S.Array(slug),
    models: S.Array(short).check(S.isMinLength(1), S.isMaxLength(8)),
    reps: S.Int.check(S.isBetween({ minimum: 1, maximum: 10 })),
    policy: OfflinePolicy,
  },
  Start: {
    models: S.optionalKey(S.Array(EvalModel).check(S.isMaxLength(8))),
    omitSkills: S.optionalKey(S.Boolean),
    approveExamples: S.optionalKey(S.Boolean),
    revision: short,
    suite: slug,
    variants: S.Array(short),
    tasks: S.Array(slug),
    reps: S.Int.check(S.isBetween({ minimum: 1, maximum: 10 })),
    simulation: S.Boolean,
    draft: S.String.check(S.isMaxLength(262144)),
    budget: S.Number.check(S.isBetween({ minimum: 0, maximum: 10000 })),
  },
  Cancel: { id: short },
  Rescore: { id: short },
  Capture: {
    revision: short,
    suite: slug,
    task: slug,
    title: short,
    prompt: text,
    criteria: text,
    base: short,
    examples: S.optionalKey(Examples),
  },
});

export type EvalAction = typeof EvalAction.Type;

export const EvalRequest = S.Struct({ project: short, action: EvalAction });

export type EvalRequest = typeof EvalRequest.Type;

export const pending = (t: Trial) =>
  ["Queued", "Running", "Waiting", "Scoring"].includes(t.status);

export function totals(trials: readonly Trial[]) {
  const scored = trials.filter(
    (t) => t.status === "Passed" || t.status === "Failed",
  );

  const timed = trials.filter((t) => t.seconds !== undefined);

  const cost = trials.reduce(
    (sum, t) => sum + (t.cost ?? 0) + (t.judgeCost ?? 0),
    0,
  );

  return {
    count: trials.length,
    passed: scored.filter((t) => t.status === "Passed").length,
    scored: scored.length,
    cost,
    known: trials.some(
      (t) => t.cost !== undefined || t.judgeCost !== undefined,
    ),
    partial: trials.some(
      (t) => t.cost === undefined || t.judgeCost === undefined,
    ),
    average: timed.length
      ? timed.reduce((sum, t) => sum + (t.seconds ?? 0), 0) / timed.length
      : null,
  };
}

export function outcome(row: readonly Trial[]) {
  const t = totals(row);

  if (!t.count) return "Missing";

  if (t.scored === t.count)
    return t.passed === t.count ? "Passed" : t.passed ? "Mixed" : "Failed";

  return (
    row.find(pending)?.status ??
    row.find((t) => !["Passed", "Failed"].includes(t.status))?.status ??
    "Unscored"
  );
}

export function delta(rows: readonly (readonly Trial[])[]) {
  const [a, b] = rows.map(totals);

  if (
    !a ||
    !b ||
    !a.scored ||
    a.scored !== a.count ||
    b.scored !== b.count ||
    a.count !== b.count
  )
    return "";

  return a.passed === b.passed
    ? "Unchanged"
    : a.passed < b.passed
      ? "Improved"
      : "Regressed";
}
