import {
  cpSync,
  mkdtempSync,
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
