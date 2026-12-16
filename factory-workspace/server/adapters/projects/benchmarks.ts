import { checkModel } from "../../../shared/models.ts";
import { Predicate, Schema as S } from "effect";
import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { parseDocument, stringify } from "yaml";
import {
  permitted,
  type Factory,
  type Project,
} from "../../../shared/contracts.ts";
import {
  Examples,
  modelLabel,
  type EvalAction,
  type Suite,
} from "../../../shared/evaluations.ts";
import { explain } from "../../domain/errors.ts";
import { git } from "../workspace.ts";
import { check } from "./manifest.ts";
import { readFactory, revision } from "./factory.ts";

type Change = {
  worker: string;
  model?: string;
  harness?: { type: string; model: string; auth?: unknown };
};

type Setup = { name: string; workers?: Change[] };

type Definition = {
  name: string;
  scopeMode?: string;
  description?: string;
  tasks: string[];
  configurations?: Setup[];
  correctnessScorer?: { model?: string; runner?: string };
};

type TaskFile = {
  title: string;
  prompt: string;
  successCriteria: string;
  startingRepoRefs?: (
    string | { codeForge: string; owner: string; repo: string; ref: string }
  )[];
  "x-factory-code"?: { base?: string; examples?: unknown };
};

export type Label = {
  value: string;
  score: number;
  "x-sketchcast"?: { unscored?: boolean };
};

type Judge = {
  name: string;
  scopeMode?: string;
  model?: string;
  labels: Label[];
  passingScore: number;
  secrets?: unknown;
  runner?: unknown;
  mcpServers?: unknown;
};

const slug = /^[a-z0-9][a-z0-9-]{0,199}$/;

export const hash = (data: string) =>
  createHash("sha256").update(data).digest("hex");

// Walk each existing component, including the final file, before reading or writing.
export function safePath(root: string, ...parts: string[]) {
  let path = root;

  for (const part of parts) {
    if (!part || part === "." || part === ".." || /[\\/]/.test(part))
      throw Error("Invalid benchmark path.");
    path = join(path, part);

    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error("Benchmark symlink rejected: " + part);
  }

  return path;
}

export function readText(path: string, limit = 262144) {
  const info = lstatSync(path);

  if (!info.isFile() || info.size > limit)
    throw Error("Expected a bounded regular file at " + path);

  return readFileSync(path, "utf8");
}

export function folders(path: string) {
  if (!lstatSync(path, { throwIfNoEntry: false })) return [];

  return readdirSync(path, { withFileTypes: true })
    .flatMap((f) => {
      if (f.isSymbolicLink())
        throw Error("Benchmark symlink rejected: " + f.name);

      return f.isDirectory() ? [f.name] : [];
    })
    .sort();
}

function judge(root: string) {
  const path = safePath(root, "scorers", "correctness", "scorer.md");

  if (!lstatSync(path, { throwIfNoEntry: false }))
    return {
      name: "Correctness",
      labels: [
        { value: "pass", score: 1 },
        { value: "fail", score: 0 },
      ],
      passingScore: 1,
      rubric:
        "Check every success criterion against the final patch and worker reports. Pass only if every criterion is supported by evidence.",
      model: "",
    };

  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]+)$/.exec(
    readText(path),
  );

  if (!match?.[2].trim()) throw Error("Missing correctness rubric.");
  const j = check<Judge>(path, "scorer", match[1]);

  if (j.scopeMode !== "task" || j.runner || j.secrets || j.mcpServers)
    throw Error(
      "Use a task scorer without external runner, secrets or MCP setup.",
    );

  if (
    new Set(j.labels.map((l) => l.value)).size !== j.labels.length ||
    !j.labels.some((l) => l.score >= j.passingScore) ||
    !j.labels.some((l) => l.score < j.passingScore)
  )
    throw Error("Provide unique scorer labels on both sides of passingScore.");

  return { ...j, rubric: match[2].trim(), model: j.model ?? "" };
}

export function configured(factory: Factory, variant: Setup): Factory {
  const changes = new Map((variant.workers ?? []).map((w) => [w.worker, w]));

  if (changes.size !== (variant.workers?.length ?? 0))
    throw Error("Duplicate worker override.");

  for (const [id, change] of changes) {
    checkModel(change.model ?? change.harness?.model ?? "");

    if (!factory.workers.some((w) => w.id === id))
      throw Error("Unknown benchmark worker: " + id);

    if (
      change.harness &&
      (!["codex", "claude-code"].includes(change.harness.type) ||
        change.harness.auth)
    )
      throw Error("Unsupported benchmark harness or credentials.");
  }

  return {
    ...factory,
    workers: factory.workers.map((w) => {
      const c = changes.get(w.id);

      return c
        ? {
            ...w,
            provider: c.harness?.type ?? w.provider,
            model: c.harness?.model ?? c.model ?? w.model,
          }
        : w;
    }),
  };
}

function pin(t: TaskFile, p: Project, head: string) {
  if ((t.startingRepoRefs?.length ?? 0) > 1)
    throw Error("Local evaluation supports one repository per task.");
  const ref = t.startingRepoRefs?.[0];

  if (!ref) {
    const base = t["x-factory-code"]?.base ?? head;

    if (!Predicate.isString(base) || !/^[a-f0-9]{40}$/i.test(base))
      throw Error("Invalid local base commit.");

    return base;
  }

  const full = Predicate.isString(ref)
    ? ref
    : ref.codeForge + ":" + ref.owner + "/" + ref.repo + "@" + ref.ref;

  if (
    !/^.+@[a-f0-9]{40}$/i.test(full) ||
    !p.githubRepo ||
    full.slice(0, -41).toLowerCase() !==
      "github.com:" + p.githubRepo.toLowerCase()
  )
    throw Error("Task repository does not match the GitHub origin.");

  return full.slice(-40);
}

function load(
  root: string,
  id: string,
  p: Project,
  factory: Factory,
  head: string,
  scorer: ReturnType<typeof judge>,
) {
  if (!slug.test(id)) throw Error("Use a lowercase benchmark slug.");
  const path = safePath(root, "benchmarks", id, "suite.yaml");
  const raw = readText(path);
  const def = check<Definition>(path, "benchmark-suite", raw);

  if (def.scopeMode !== "task")
    throw Error(
      "Only whole-task benchmarks can run here. Set scopeMode to task.",
    );

  if (def.correctnessScorer?.runner)
    throw Error("Custom judge runners are unsupported.");
  const configs = def.configurations ?? [{ name: "Baseline" }];

  if (
    new Set(configs.map((v) => v.name)).size !== configs.length ||
    configs.some((v) => v.name.length > 200 || v.name === "Studio draft")
  )
    throw Error("Use unique configuration names. Studio draft is reserved.");

  const variants = configs.map((v) => {
    configured(factory, v);

    return {
      name: v.name,
      description:
        v.workers
          ?.map(
            (w) =>
              w.worker +
              " → " +
              (w.model ?? w.harness?.type + " / " + w.harness?.model),
          )
          .join(", ") || "Project factory",
    };
  });

  const dir = safePath(root, "benchmarks", id, "tasks");

  const extras = readdirSync(dir).filter(
    (n) => n.endsWith(".yaml") && !def.tasks.includes(n.slice(0, -5)),
  );

  if (extras.length) throw Error("Unlisted task: " + extras[0]);

  const tasks = def.tasks.map((task) => {
    if (!slug.test(task)) throw Error("Invalid task slug: " + task);
    const file = safePath(dir, task + ".yaml");
    const t = check<TaskFile>(file, "benchmark-task", readText(file));

    const rawExamples = t["x-factory-code"]?.examples;

    if (rawExamples !== undefined && factory.sketchcastRunner)
      throw Error("The project runner cannot grade local examples.");

    const examples =
      rawExamples === undefined
        ? undefined
        : S.decodeUnknownSync(Examples)(rawExamples);

    return {
      ...(examples ? { examples } : undefined),
      id: task,
      title: t.title,
      prompt: t.prompt,
      criteria: t.successCriteria,
      base: pin(t, p, head),
    };
  });

  checkModel(def.correctnessScorer?.model ?? scorer.model);

  const suite: Suite = {
    id,
    name: def.name,
    description: def.description ?? "",
    variants,
    tasks,
    scorer: scorer.name,
    rubric: scorer.rubric,
    threshold: scorer.passingScore,
    problem: "",
  };

  return {
    suite,
    configs,
    raw,
    model: def.correctnessScorer?.model ?? scorer.model,
  };
}

export function benchmarks(p: Project) {
  const factory = readFactory(p.path);

  if (!factory)
    throw Error("Create a project factory in Studio before adding benchmarks.");
  const root = dirname(join(p.path, factory.path));
  const head = git(p.path, "rev-parse", "HEAD").trim();
  const issues: string[] = [];

  const defaults = check<{
    scorerDefaults?: Pick<Judge, "model" | "secrets" | "runner" | "mcpServers">;
  }>(factory.path, "factory", factory.source).scorerDefaults;

  if (
    !factory.sketchcastRunner &&
    (defaults?.runner || defaults?.secrets || defaults?.mcpServers)
  )
    throw Error("Local scoring cannot use runner, secrets or MCP defaults.");
  const rubric = judge(root);
  const scorer = { ...rubric, model: rubric.model || defaults?.model || "" };

  const discovered = folders(safePath(root, "benchmarks")).flatMap((id) => {
    try {
      return [load(root, id, p, factory, head, scorer)];
    } catch (e) {
      issues.push(id + " · " + explain(e));

      return [];
    }
  });

  const names = new Set<string>();
  const duplicates = new Set<string>();

  for (const { suite } of discovered) {
    if (names.has(suite.name)) duplicates.add(suite.name);
    names.add(suite.name);
  }

  for (const name of duplicates)
    issues.push("Duplicate benchmark suite name: " + name);
  const plans = discovered.filter(({ suite }) => !duplicates.has(suite.name));

  const digest = hash(
    JSON.stringify([
      head,
      p.revision,
      revision(factory),
      scorer,
      plans,
      issues,
    ]),
  );

  return { plans, issues, root, head, scorer, factory, digest };
}

export type Benchmarks = ReturnType<typeof benchmarks>;

export function capture(
  p: Project,
  data: Benchmarks,
  a: Extract<EvalAction, { _tag: "Capture" }>,
) {
  const { root, plans } = data;
  const plan = plans.find((x) => x.suite.id === a.suite);

  if (!a.title.trim() || !a.prompt.trim() || !a.criteria.trim())
    throw Error("Enter a title, prompt and success criteria.");

  if (
    !/^[a-f0-9]{40}$/i.test(a.base) ||
    git(p.path, "rev-parse", "--verify", a.base + "^{commit}").trim() !== a.base
  )
    throw Error("Choose an existing starting commit.");

  if (data.factory.sketchcastRunner && a.examples)
    throw Error("The project runner cannot grade local examples.");

  if (data.factory.sketchcastRunner && !p.githubRepo)
    throw Error("Connect the GitHub origin first.");
  const dir = safePath(root, "benchmarks", a.suite);

  if (!plan && plans.some((x) => x.suite.name === a.suite))
    throw Error("Choose a unique suite name.");

  if (!plan && lstatSync(dir, { throwIfNoEntry: false }))
    throw Error("Fix the existing suite before editing it.");
  const file = safePath(dir, "suite.yaml");
  const target = safePath(dir, "tasks", a.task + ".yaml");

  const doc = parseDocument(
    plan?.raw ??
      stringify({
        name: a.suite,
        scopeMode: "task",
        configurations: [{ name: "baseline" }],
        tasks: [],
      }),
  );

  doc.addIn(["tasks"], a.task);
  const yaml = doc.toString();

  const task = stringify({
    title: a.title,
    prompt: a.prompt,
    successCriteria: a.criteria,
    ...(p.githubRepo
      ? { startingRepoRefs: ["github.com:" + p.githubRepo + "@" + a.base] }
      : undefined),
    ...(!p.githubRepo || a.examples
      ? {
          "x-factory-code": {
            ...(!p.githubRepo ? { base: a.base } : undefined),
            ...(a.examples ? { examples: a.examples } : undefined),
          },
        }
      : undefined),
  });

  check(file, "benchmark-suite", yaml);
  check(target, "benchmark-task", task);
  mkdirSync(dirname(target), { recursive: true });
  const tmp = file + "." + randomUUID();
  writeFileSync(target, task, { flag: "wx" });

  try {
    writeFileSync(tmp, yaml, { flag: "wx" });

    if (
      plan
        ? readText(file) !== plan.raw
        : lstatSync(file, { throwIfNoEntry: false })
    )
      throw Error("Suite changed. Reload before saving.");
    renameSync(tmp, file);
  } catch (e) {
    unlinkSync(target);

    if (lstatSync(tmp, { throwIfNoEntry: false })) unlinkSync(tmp);
    throw e;
  }
}

type Start = Extract<EvalAction, { _tag: "Start" }>;

function select(p: Project, data: Benchmarks, a: Start) {
  const plan = data.plans.find((x) => x.suite.id === a.suite);

  if (!plan) throw Error("Select an available benchmark.");
  const variants = [...plan.suite.variants];

  if (data.factory.sketchcastRunner && (a.omitSkills || a.models?.length))
    throw Error("The project runner chooses its models and skills.");

  const factory = a.omitSkills
    ? readFactory(p.path, undefined, true)
    : data.factory;

  if (!factory) throw Error("Factory unavailable.");

  const definitions = new Map(
    plan.configs.map((v) => [v.name, configured(factory, v)]),
  );

  if (a.draft) {
    const draft = readFactory(p.path, a.draft, a.omitSkills);

    if (
      !draft ||
      draft.sketchcastRunner ||
      data.factory.sketchcastRunner ||
      draft.warning ||
      !permitted(draft, "local")
    )
      throw Error(draft?.warning || "Use a supported local Studio draft.");
    variants.push({
      name: "Studio draft",
      description: "Unsaved blueprint · " + hash(a.draft).slice(0, 8),
    });
    definitions.set("Studio draft", draft);
  }

  for (const choice of a.models ?? []) {
    checkModel(choice.model);
    const name = modelLabel(choice);

    if (definitions.has(name))
      throw Error("Duplicate model comparison: " + name);
    definitions.set(name, {
      ...factory,
      workers: factory.workers.map((w) => ({ ...w, ...choice })),
    });
    variants.push({
      name,
      model: choice,
      description: "All workers · " + name,
    });
  }

  if (
    !a.tasks.length ||
    !a.variants.length ||
    new Set(a.variants).size !== a.variants.length ||
    new Set(a.tasks).size !== a.tasks.length ||
    a.tasks.length * a.variants.length * a.reps > 60
  )
    throw Error("Select 1–60 distinct trials per evaluation.");

  const chosen = a.variants.map((name) => {
    const setup = variants.find((v) => v.name === name);

    if (!setup) throw Error("Unknown configuration.");

    return setup;
  });

  const tasks = a.tasks.map((id) => {
    const task = plan.suite.tasks.find((t) => t.id === id);

    if (!task) throw Error("Unknown benchmark task.");

    if (git(p.path, "cat-file", "-t", task.base).trim() !== "commit")
      throw Error("Missing Git commit for " + id);

    return task;
  });

  return {
    suite: { ...plan.suite, variants: chosen, tasks },
    definitions,
    model: plan.model,
  };
}

function editExamples(
  data: Benchmarks,
  a: Extract<EvalAction, { _tag: "EditExamples" }>,
) {
  const task = data.plans
    .find((x) => x.suite.id === a.suite)
    ?.suite.tasks.find((t) => t.id === a.task);

  if (!task || data.factory.sketchcastRunner)
    throw Error("Choose an existing local task.");

  const path = safePath(
    data.root,
    "benchmarks",
    a.suite,
    "tasks",
    a.task + ".yaml",
  );

  const raw = readText(path);
  const doc = parseDocument(raw);
  doc.setIn(["x-factory-code", "examples"], a.examples);
  const updated = doc.toString();
  check(path, "benchmark-task", updated);

  if (Buffer.byteLength(updated) > 262144)
    throw Error("The updated task exceeds 256 KiB.");
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, updated, { flag: "wx", mode: lstatSync(path).mode });

  try {
    if (readText(path) !== raw) throw Error("Task changed. Refresh first.");
    renameSync(tmp, path);
  } finally {
    if (lstatSync(tmp, { throwIfNoEntry: false })) unlinkSync(tmp);
  }
}

export function inspectBenchmarks(p: Project) {
  const data = benchmarks(p);

  return {
    ...data,
    select: (a: Start) => select(p, data, a),
    editExamples: (a: Extract<EvalAction, { _tag: "EditExamples" }>) =>
      editExamples(data, a),
    capture: (a: Extract<EvalAction, { _tag: "Capture" }>) =>
      capture(p, data, a),
  };
}
