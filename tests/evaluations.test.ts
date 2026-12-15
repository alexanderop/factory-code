import { runExamples } from "../server/adapters/evaluationExamples.ts";
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, onTestFinished } from "vitest";
import { Project } from "../shared/contracts.ts";
import {
  EvalAction,
  delta,
  outcome,
  totals,
  type Trial,
} from "../shared/evaluations.ts";
import { git } from "../server/adapters/workspace.ts";
import { inspectBenchmarks } from "../server/adapters/projects/benchmarks.ts";
import { matrix } from "../server/features/evaluations/service.ts";
import { evaluationStore } from "../server/adapters/evaluationStore.ts";

function fixture() {
  const path = mkdtempSync(join(tmpdir(), "factory-benchmark-"));
  onTestFinished(() => rmSync(path, { recursive: true, force: true }));
  const root = join(path, "factory");
  cpSync("starter", root, { recursive: true });
  appendFileSync(
    join(root, "factory.yaml"),
    "\nscorerDefaults: {model: rubric-model}\n",
  );
  git(path, "init", "-b", "main");
  git(path, "add", ".");
  git(
    path,
    "-c",
    "user.name=Tester",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-m",
    "Initial",
  );

  const project = Project.make({
    id: "test",
    name: "Test",
    path,
    branch: "main",
    revision: "one",
    problem: "",
    example: false,
    factory: null,
  });

  const data = inspectBenchmarks(project);

  const a = EvalAction.cases.Capture.make({
    suite: "cases",
    task: "empty",
    title: "Empty cart",
    prompt: "Fix the empty cart.",
    criteria: "Return zero.",
    base: data.head,
    revision: data.digest,
  });

  data.capture(a);

  return {
    project,
    root,
    dir: join(root, "benchmarks/cases"),
    a,
    data: inspectBenchmarks(project),
  };
}

it("creates pinned task files, inherits the judge model and refuses duplicate saves", () => {
  const { project, data, a, dir } = fixture();
  expect(data.issues).toEqual([]);
  const plan = data.plans[0];
  expect(plan.suite.tasks[0]).toMatchObject({
    base: a.base,
    criteria: a.criteria,
  });
  expect(plan.model).toBe("rubric-model");
  const before = readFileSync(join(dir, "tasks/empty.yaml"), "utf8");
  expect(() => data.capture({ ...a, prompt: "Replace" })).toThrow();
  expect(readFileSync(join(dir, "tasks/empty.yaml"), "utf8")).toEqual(before);
  expect(inspectBenchmarks(project).digest).toEqual(data.digest);
});

it("rejects foreign task pins and refuses paths that escape through symlinks", () => {
  const { project, a, dir } = fixture();
  const file = join(dir, "tasks/empty.yaml");
  appendFileSync(
    file,
    "startingRepoRefs: [github.com:someone/another@" + a.base + "]\n",
  );
  expect(inspectBenchmarks(project).issues.join()).toContain("GitHub origin");
  rmSync(file);
  symlinkSync(join(dir, "suite.yaml"), file);
  expect(inspectBenchmarks(project).issues.join()).toContain("symlink");
});

it("reports unsupported scopes and unknown workers instead of silently running the baseline", () => {
  const { project, dir } = fixture();
  const file = join(dir, "suite.yaml");
  writeFileSync(file, "name: Test\nworker: developer\ntasks: [empty]\n");
  expect(inspectBenchmarks(project).issues.join()).toContain("whole-task");
  writeFileSync(
    file,
    "name: Test\nscopeMode: task\ntasks: [empty]\nconfigurations:\n  - name: Alternate\n    workers: [{worker: missing, model: test}]\n",
  );
  expect(inspectBenchmarks(project).issues.join()).toContain(
    "Unknown benchmark worker",
  );
});

it("keeps the saved factory intact when comparing an unsaved draft", () => {
  const { data } = fixture();

  const action = EvalAction.cases.Start.make({
    suite: "cases",
    tasks: ["empty"],
    variants: ["baseline", "Studio draft"],
    simulation: false,
    budget: 0,
    reps: 2,
    revision: data.digest,
    draft: data.factory.source.replace("Shared workflow", "Candidate"),
  });

  const selected = data.select(action);
  expect(selected.definitions.get("baseline")?.name).toBe("Shared workflow");
  expect(selected.definitions.get("Studio draft")?.name).toBe("Candidate");
  expect(
    matrix(selected.suite, 2).map((t) => [t.variant, t.repetition]),
  ).toEqual([
    ["baseline", 1],
    ["baseline", 2],
    ["Studio draft", 1],
    ["Studio draft", 2],
  ]);
  expect(() => data.select({ ...action, tasks: ["empty", "empty"] })).toThrow(
    "distinct",
  );
});

it("preserves results and patches after a restart without rerunning unfinished work", () => {
  const { project, data } = fixture();
  const suite = data.plans[0].suite;
  const db = evaluationStore(project.path);
  const trials = matrix(suite, 3);
  db.save({
    id: "first",
    project: project.id,
    created: 1,
    source: "Live",
    revision: data.digest,
    suite,
    trials: [
      { ...trials[0], status: "Passed" },
      { ...trials[1], status: "Scoring", patch: "saved" },
      trials[2],
    ],
  });
  db.close();
  const recovered = evaluationStore(project.path);

  try {
    const rows = recovered.list(project.id)[0].trials;
    expect(rows.map((t) => t.status)).toEqual(["Passed", "Unscored", "Error"]);
    expect(rows[1].patch).toBe("saved");
    expect(recovered.list("other")).toEqual([]);
  } finally {
    recovered.close();
  }
});

it("only compares complete, equally sized groups and marks partial spending", () => {
  const pass: Trial = {
    task: "empty",
    variant: "a",
    status: "Passed",
    repetition: 1,
    reason: "",
    trace: [],
    cost: 2,
    judgeCost: 1,
  };

  const fail: Trial = { ...pass, status: "Failed" };

  const fake: Trial = {
    task: "empty",
    variant: "b",
    status: "Simulated",
    repetition: 1,
    reason: "",
    trace: [],
  };

  expect(totals([pass, fake])).toMatchObject({
    scored: 1,
    cost: 3,
    partial: true,
    passed: 1,
  });
  expect(outcome([pass, fail])).toBe("Mixed");
  expect(delta([[pass], [fake]])).toBe("");
  expect(delta([[pass], [fail, pass]])).toBe("");
  expect(delta([[pass], [fail]])).toBe("Regressed");
  expect(delta([[fail], [pass]])).toBe("Improved");
});

it("replays pinned code, excludes dirty edits and resets module state per example", async () => {
  const { project } = fixture();
  const file = "math.ts";
  const path = join(project.path, file);
  writeFileSync(
    path,
    "let calls=0; export function total(x:number,y:number){return {answer:x+y,calls:++calls}}",
  );
  git(project.path, "add", file);
  git(
    project.path,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-m",
    "fixture",
  );
  const head = git(project.path, "rev-parse", "HEAD").trim();

  const spec = {
    file,
    export: "total",
    cases: [
      { args: [2, 3], expected: { calls: 1, answer: 5 } },
      { args: [5, 6], expected: { answer: 11, calls: 1 } },
    ],
  };

  writeFileSync(path, "export function total(){return 0}");
  const signal = new AbortController().signal;
  const original = await runExamples(project.path, head, spec, signal);
  expect(original.map((c) => c.passed)).toEqual([true, true]);
  const live = await runExamples(project.path, undefined, spec, signal);
  expect(live[0]).toEqual({ passed: false, actual: "0" });
});

it("reports unsupported code, unsafe paths and missing exports separately from mismatches", async () => {
  const { project } = fixture();
  const file = "math.js";
  const path = join(project.path, file);
  const spec = { file, export: "total", cases: [{ args: [], expected: 0 }] };
  const signal = new AbortController().signal;
  const run = () => runExamples(project.path, undefined, spec, signal);
  await expect(
    runExamples(
      project.path,
      undefined,
      { ...spec, file: "../math.js" },
      signal,
    ),
  ).rejects.toThrow();
  await expect(run()).rejects.toThrow("Cannot read");
  writeFileSync(path, "export const other=1");
  await expect(run()).rejects.toThrow("No exported function");
  writeFileSync(path, "import x from './other.js'; export const total=()=>x");
  await expect(run()).rejects.toThrow("standalone module");
  writeFileSync(path, "export const total=()=>NaN");
  await expect(run()).rejects.toThrow("JSON value");
  const controller = new AbortController();
  controller.abort();
  await expect(
    runExamples(project.path, undefined, spec, controller.signal),
  ).rejects.toThrow();
});

it("updates just the examples, preserving pins, custom metadata and the previous snapshot", () => {
  const { project, dir } = fixture();
  const file = join(dir, "tasks/empty.yaml");
  appendFileSync(file, "# team note\nx-team: cart\n");
  const current = inspectBenchmarks(project);
  const original = current.plans[0].suite.tasks[0];

  const examples = {
    file: "cart.js",
    export: "total",
    cases: [{ args: [10, 0], expected: 0 }],
  };

  current.editExamples(
    EvalAction.cases.EditExamples.make({
      suite: "cases",
      task: "empty",
      revision: current.digest,
      examples,
    }),
  );
  const next = inspectBenchmarks(project);
  expect(next.digest).not.toEqual(current.digest);
  expect(next.plans[0].suite.tasks[0]).toEqual({ ...original, examples });
  expect(original.examples).toBeUndefined();
  expect(readFileSync(file, "utf8")).toContain("# team note");
  expect(readFileSync(file, "utf8")).toContain("x-team: cart");
});

it("validates the Vue teaching tasks with the Open Factory Spec schemas", () => {
  const { project, root } = fixture();
  cpSync("examples/vue/benchmarks", join(root, "benchmarks"), {
    recursive: true,
  });
  const data = inspectBenchmarks({ ...project, githubRepo: "vuejs/core" });
  expect(data.issues).toEqual([]);
  const vue = data.plans.find((p) => p.suite.id === "vue-shared");
  expect(vue?.suite.tasks.map((t) => t.examples?.cases.length)).toEqual([
    2, 2, 1,
  ]);
});

it("compares worker models without carrying skill prompts or mutating the saved workflow", () => {
  const { project, root } = fixture();

  for (const path of ["skills/shared", "workers/developer/skills/local"]) {
    const dir = join(root, path);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "SKILL.md"),
      "---\nname: " +
        path.split("/").at(-1) +
        "\ndescription: marker\n---\nprompt-marker",
    );
  }

  const data = inspectBenchmarks(project);

  const models = [
    { provider: "codex", model: "first" },
    { provider: "claude-code", model: "second" },
  ] as const;

  const variants = ["codex / first", "claude-code / second"];

  const action = EvalAction.cases.Start.make({
    suite: "cases",
    tasks: ["empty"],
    variants,
    simulation: false,
    budget: 0,
    reps: 1,
    revision: data.digest,
    draft: "",
    models,
    omitSkills: true,
  });

  const selected = data.select(action);

  for (const [index, name] of variants.entries()) {
    const workers = selected.definitions.get(name)?.workers ?? [];
    expect(workers.length).toBeGreaterThan(1);

    for (const worker of workers) {
      expect(worker).toMatchObject(models[index]);
      expect(worker.body).not.toContain("prompt-marker");
    }
  }

  expect(
    data.factory.workers
      .find((w) => w.id === "developer")
      ?.body.match(/prompt-marker/g),
  ).toHaveLength(2);
  expect(() =>
    data.select({ ...action, models: [models[0], models[0]] }),
  ).toThrow("Duplicate");
});
