import { Task } from "../../../shared/tasks.ts";
import { randomUUID } from "node:crypto";
import { Effect } from "effect";
import {
  Action,
  permitted,
  runnerTrusted,
  type Factory,
  type Project,
  type Run,
} from "../../../shared/contracts.ts";
import {
  pending,
  totals,
  type Catalog,
  type Evaluation,
  type EvalRequest,
  noAgent,
  type OfflinePolicy,
  type SandboxCatalog,
  type BenchmarkTask,
  type Examples,
  type ExampleResult,
  EvalAction,
  type Trial,
  type Suite,
} from "../../../shared/evaluations.ts";
import { explain } from "../../domain/errors.ts";
import type { RunService } from "../runs/service.ts";

type Engine = Pick<RunService, "store" | "act">;

type Start = Extract<EvalAction, { _tag: "Start" }>;

type Job = { record: Evaluation; abort: AbortController };

type Selection = {
  suite: Suite;
  definitions: Map<string, Factory>;
  offlineModels?: Map<string, string>;
  model: string;
};

type Benchmarks = {
  head: string;
  digest: string;
  issues: string[];
  factory: Factory;
  plans: { suite: Suite; model: string }[];
  scorer: { labels: { value: string; score: number }[] };
  select: (a: Start) => Selection;
  editExamples: (a: Extract<EvalAction, { _tag: "EditExamples" }>) => void;
  capture: (a: Extract<EvalAction, { _tag: "Capture" }>) => void;
};

interface EvaluationPorts {
  sandboxCatalog: () => SandboxCatalog | undefined;
  sandboxTrial: (
    project: string,
    task: BenchmarkTask,
    t: Trial,
    policy: OfflinePolicy,
    modelId: string,
    signal: AbortSignal,
  ) => Promise<Trial>;
  runExamples: (
    cwd: string,
    commit: string | undefined,
    examples: Examples,
    signal: AbortSignal,
  ) => Promise<readonly ExampleResult[]>;
  benchmarks: (p: Project) => Benchmarks;
  evaluationStore: (home: string) => {
    list: (project: string) => Evaluation[];
    save: (record: Evaluation) => void;
    close: () => void;
  };
  imported: (
    root: string,
    p: Project,
    suite: Suite,
    issues: string[],
  ) => Evaluation[];
  sketchcastTrial: (
    home: string,
    p: Project,
    suite: Suite,
    t: Trial,
    simulation: boolean,
    signal: AbortSignal,
  ) => Promise<Trial>;
  judgeTrial: (
    home: string,
    provider: string,
    model: string,
    labels: Benchmarks["scorer"]["labels"],
    suite: Suite,
    task: Suite["tasks"][number],
    t: Trial,
    signal: AbortSignal,
  ) => Promise<Trial>;
}

export function matrix(suite: Suite, reps: number): Trial[] {
  return suite.tasks.flatMap((t) =>
    suite.variants.flatMap((v) =>
      Array.from({ length: reps }, (_, i): Trial => ({
        task: t.id,
        variant: v.name,
        repetition: i + 1,
        status: "Queued",
        reason: "",
        trace: [],
      })),
    ),
  );
}

function wait(
  engine: Engine,
  id: string,
  signal: AbortSignal,
  progress: (r: Run) => void,
) {
  return new Promise<Run>((resolve, reject) => {
    function done() {
      detach();
      signal.removeEventListener("abort", stop);
    }

    function stop() {
      done();

      try {
        engine.act(Action.cases.Stop.make({ id }));
      } catch {
        /* Already ended */
      }

      reject(Error("Cancelled"));
    }

    function update() {
      try {
        const r = engine.store.get(id);

        if (r.status === "running" || r.status === "waiting") {
          progress(r);

          return;
        }

        done();
        resolve(r);
      } catch (e) {
        done();
        reject(e);
      }
    }

    const detach = engine.store.subscribe(update);
    signal.addEventListener("abort", stop, { once: true });

    if (signal.aborted) stop();
    else update();
  });
}

function evidence(r: Run, t: Trial): Trial {
  const models = r.usage?.flatMap((u) => u.models) ?? [];
  const priced = models.length && models.every((m) => m.cost !== undefined);
  const ok = r.status === "completed";

  return {
    ...t,
    thread: r.id,
    status: ok ? "Scoring" : r.status === "cancelled" ? "Cancelled" : "Error",
    shipped: ok,
    reason: ok
      ? ""
      : r.entries.findLast((e) => e.kind === "error")?.text || r.status,
    seconds: (r.updated - r.created) / 1000,
    ...(priced
      ? { cost: models.reduce((n, m) => n + (m.cost ?? 0), 0) }
      : undefined),
    patch: r.diff.slice(0, 24000),
    trace: r.entries
      .flatMap((e) =>
        ["result", "route", "error", "answer"].includes(e.kind)
          ? [e.stage + " · " + e.text.slice(0, 1400)]
          : [],
      )
      .slice(-16),
  };
}

export function evaluations(
  home: string,
  engine: Engine,
  ports: EvaluationPorts,
) {
  const { benchmarks, evaluationStore, imported, sketchcastTrial, judgeTrial } =
    ports;

  const db = evaluationStore(home);
  const active = new Map<string, Job>();
  let closed = false;
  const { store } = engine;

  function project(id: string) {
    const p = store.state().projects.find((p) => p.id === id);

    if (!p || p.folder || p.example || p.inherited)
      throw Error("Choose a local Git project with its own factory.");

    return p;
  }

  function judge(data: Benchmarks) {
    const providers = store.state().providers;

    const preferred = data.factory.workers.find(
      (w) => w.id === data.factory.steps[0]?.worker,
    )?.provider;

    if (
      (preferred === "codex" || preferred === "claude-code") &&
      providers.includes(preferred)
    )
      return preferred;

    return providers.find((p) => p === "codex" || p === "claude-code") ?? "";
  }

  function examplesAllowed(data: Benchmarks) {
    const modes = store.state().managedModes;

    return (
      !data.factory.sketchcastRunner &&
      permitted(data.factory, "local") &&
      (!modes || modes.includes("full"))
    );
  }

  function blocked(p: Project, data: Benchmarks) {
    if (!permitted(data.factory, "local"))
      return "Local factory runs are disabled.";

    if (data.factory.sketchcastRunner) {
      if (
        !runnerTrusted(p) ||
        p.factory?.sketchcastRunner !== data.factory.sketchcastRunner
      )
        return "Enable the Sketchcast runner in the project workflow before launching.";
      const modes = store.state().managedModes;

      if (modes && !modes.includes("full"))
        return "Project commands are disabled by managed policy.";
    } else if (data.factory.warning || !judge(data))
      return (
        data.factory.warning || "Install Codex or Claude Code to judge trials."
      );

    return "";
  }

  function list(p: Project, data: Benchmarks): Catalog {
    const issues = [...data.issues];
    const sketchcast = !!data.factory.sketchcastRunner;
    const runs = db.list(p.id);
    const sandbox = examplesAllowed(data) ? ports.sandboxCatalog() : undefined;

    if (sketchcast)
      for (const plan of data.plans)
        try {
          runs.push(...imported(p.path, p, plan.suite, issues));
        } catch (e) {
          issues.push(explain(e));
        }

    return {
      ...(sandbox ? { sandbox } : undefined),
      suites: data.plans.map((x) => x.suite),
      revision: data.digest,
      head: data.head,
      issues,
      sketchcast,
      blocked: blocked(p, data),
      judge: sketchcast ? "Sketchcast" : judge(data),
      active: active.get(p.id)?.record.id ?? "",
      runs: runs.sort((a, b) => b.created - a.created),
    };
  }

  function publish(record: Evaluation, stopped = false) {
    const total = record.trials.length;
    const done = record.trials.filter((t) => !pending(t)).length;

    const failed = record.trials.some(
      (t) => t.status === "Error" || t.status === "Unscored",
    );

    store.saveTask(
      Task.cases.Evaluation.make({
        id: record.id,
        project: record.project,
        suite: record.suite.id,
        name: record.suite.name,
        started: record.created,
        status: stopped
          ? "stopped"
          : done < total
            ? "running"
            : failed
              ? "failed"
              : "completed",
        error:
          !stopped && done === total && failed
            ? "Some trials could not be scored."
            : "",
        done,
        total,
      }),
    );
  }

  function launch(
    p: Project,
    data: Benchmarks,
    record: Evaluation,
    selection: Selection,
    budget: number,
  ) {
    const job = { record, abort: new AbortController() };
    const signal = job.abort.signal;
    const provider = judge(data);
    const simulation = record.source === "Simulation";
    const calibrating = record.source === "Calibration";

    const save = (i: number, trial: Trial) => {
      if (closed || signal.aborted) return;
      job.record = { ...job.record, trials: job.record.trials.with(i, trial) };
      db.save(job.record);
      publish(job.record);
    };

    async function trial(i: number) {
      const t = job.record.trials[i];

      if (!pending(t)) return;
      signal.throwIfAborted();
      const current = project(p.id);

      if (
        benchmarks(current).digest !== data.digest ||
        (calibrating || record.source === "Sandbox"
          ? !examplesAllowed(data)
          : blocked(current, data))
      )
        throw Error("Project or runner changed. Review before retrying.");
      const total = totals(job.record.trials.filter((t) => !pending(t)));

      if (budget && total.count && (total.partial || total.cost >= budget))
        throw Error(
          total.partial
            ? "Cannot verify the budget with missing costs."
            : "Spending limit reached before this trial.",
        );
      const task = record.suite.tasks.find((task) => task.id === t.task);

      if (!task) throw Error("Task snapshot missing.");
      let next = t;

      if (t.status === "Queued") {
        save(i, { ...t, status: "Running" });

        if (record.source === "Sandbox") {
          const id = selection.offlineModels?.get(t.variant);

          if (!id || !record.sandbox)
            throw Error("Offline settings unavailable.");
          save(
            i,
            await ports.sandboxTrial(
              p.path,
              task,
              t,
              record.sandbox,
              id,
              signal,
            ),
          );

          return;
        }

        if (calibrating && task.examples) {
          const commit =
            t.variant === record.suite.variants[0].name ? task.base : data.head;

          const started = Date.now();

          const checks = await ports.runExamples(
            p.path,
            commit,
            task.examples,
            signal,
          );

          const passed = checks.filter((c) => c.passed).length;
          save(i, {
            ...t,
            checks,
            status: passed === checks.length ? "Passed" : "Failed",
            reason: passed + " of " + checks.length + " examples matched.",
            trace: [commit, task.examples.file + " · " + task.examples.export],
            seconds: (Date.now() - started) / 1000,
            cost: 0,
            judgeCost: 0,
          });

          return;
        }

        if (data.factory.sketchcastRunner) {
          save(
            i,
            await sketchcastTrial(home, p, record.suite, t, simulation, signal),
          );

          return;
        }

        const factory = selection.definitions.get(t.variant);

        if (!factory) throw Error("Missing factory snapshot.");

        const thread = engine.act(
          Action.cases.Start.make({
            project: p.id,
            revision: p.revision,
            from: "",
            provider: "factory",
            model: "",
            prompt: task.prompt,
          }),
          undefined,
          undefined,
          task.base,
          { id: record.id, factory },
        );

        const r = await wait(engine, thread, signal, (r) => {
          const status = r.status === "waiting" ? "Waiting" : "Running";

          if (
            job.record.trials[i].thread !== thread ||
            job.record.trials[i].status !== status
          )
            save(i, { ...t, thread, status });
        });

        next = evidence(r, t);

        if (next.status === "Scoring" && task.examples) {
          if (!examplesAllowed(data))
            throw Error("Local examples are disabled.");
          // Only persist Scoring after verification so rescore cannot bypass failed checks.
          save(i, { ...next, status: "Running" });

          const checks = await ports.runExamples(
            r.cwd,
            undefined,
            task.examples,
            signal,
          );

          const failed = checks.filter((c) => !c.passed).length;
          next = {
            ...next,
            checks,
            trace: [
              ...next.trace,
              checks.length -
                failed +
                " of " +
                checks.length +
                " examples matched.",
            ],
            ...(failed
              ? {
                  status: "Failed" as const,
                  reason:
                    failed +
                    (failed === 1
                      ? " required example failed."
                      : " required examples failed.") +
                    " Judge skipped.",
                  judgeCost: 0,
                }
              : undefined),
          };
        }

        save(i, next);

        if (next.status !== "Scoring") return;
      }

      signal.throwIfAborted();
      save(
        i,
        await judgeTrial(
          home,
          provider,
          selection.model,
          data.scorer.labels,
          record.suite,
          task,
          next,
          signal,
        ),
      );
    }

    db.save(record);
    active.set(p.id, job);
    publish(record);

    const work = Effect.forEach(
      record.trials,
      (_, i) =>
        Effect.tryPromise({
          try: () => trial(i),
          catch: explain,
        }).pipe(
          Effect.catch((message) =>
            Effect.sync(() => {
              const t = job.record.trials[i];
              save(i, {
                ...t,
                status: t.status === "Scoring" ? "Unscored" : "Error",
                reason: message.slice(0, 1600),
              });
            }),
          ),
        ),
      { discard: true },
    );

    void Effect.runPromise(work, { signal })
      .catch((e) => {
        if (!signal.aborted) console.warn("Evaluation stopped", explain(e));
      })
      .finally(() => {
        if (active.get(p.id) === job) active.delete(p.id);
      });
  }

  function cancel(id: string, job: Job) {
    job.abort.abort();
    db.save({
      ...job.record,
      trials: job.record.trials.map((t) =>
        pending(t)
          ? { ...t, status: "Cancelled", reason: "Cancelled by user." }
          : t,
      ),
    });
    active.delete(id);
    publish(job.record, true);
  }

  function request({ project: id, action: a }: EvalRequest): Catalog {
    const p = project(id);
    const job = active.get(id);

    if (EvalAction.guards.Cancel(a)) {
      if (!job || a.id !== job.record.id)
        throw Error("Evaluation has already ended.");
      cancel(id, job);
    }

    const data = benchmarks(p);

    if (EvalAction.isAnyOf(["List", "Cancel"])(a)) return list(p, data);

    if (job) throw Error("Another evaluation is running in this project.");

    if (EvalAction.guards.EditExamples(a)) {
      if (data.digest !== a.revision)
        throw Error("Task changed. Refresh before editing.");
      data.editExamples(a);

      return list(p, benchmarks(p));
    }

    if (EvalAction.guards.Capture(a)) {
      if (data.digest !== a.revision)
        throw Error("The suite changed. Reload before saving.");
      data.capture(a);

      return list(p, benchmarks(p));
    }

    if (EvalAction.guards.Sandbox(a)) {
      if (data.digest !== a.revision)
        throw Error("Benchmark changed. Refresh first.");

      const available = examplesAllowed(data)
        ? ports.sandboxCatalog()
        : undefined;

      if (!available)
        throw Error(
          "No internet mode is unavailable. Check this Mac’s sandbox and local execution policy.",
        );
      const plan = data.plans.find((x) => x.suite.id === a.suite);

      if (
        !plan ||
        !a.tasks.length ||
        a.tasks.length * a.models.length * a.reps > 60 ||
        new Set(a.tasks).size !== a.tasks.length ||
        new Set(a.models).size !== a.models.length
      )
        throw Error("Choose 1–60 distinct sandbox trials.");

      const tasks = a.tasks.map((id) => {
        const task = plan.suite.tasks.find((t) => t.id === id);

        if (!task?.examples)
          throw Error("Each offline task needs automatic examples.");

        return task;
      });

      const offlineModels = new Map<string, string>();

      const variants = a.models.map((id) => {
        const model = available.models.find((m) => m.id === id);
        const name = id === noAgent ? noAgent : model?.name;

        if (!name || offlineModels.has(name))
          throw Error(
            "Local model unavailable or duplicated. Refresh the selection.",
          );
        offlineModels.set(name, id);

        return {
          name,
          localId: id,
          description:
            id === noAgent
              ? "Unmodified pinned source"
              : "Local GGUF · " + id.slice(0, 12),
        };
      });

      const suite = {
        ...plan.suite,
        tasks,
        variants,
        scorer: "Example",
        threshold: 1,
        rubric:
          "Each hidden example must match. No agent uses the unchanged starting file.",
      };

      launch(
        p,
        data,
        {
          id: randomUUID(),
          project: id,
          created: Date.now(),
          suite,
          revision: data.digest,
          source: "Sandbox",
          sandbox: a.policy,
          trials: matrix(suite, a.reps),
        },
        { suite, definitions: new Map(), offlineModels, model: "" },
        0,
      );

      return list(p, data);
    }

    if (EvalAction.guards.Calibrate(a)) {
      if (data.digest !== a.revision)
        throw Error("Benchmark changed. Refresh first.");

      if (!examplesAllowed(data))
        throw Error("Local examples are disabled for this project.");
      const plan = data.plans.find((x) => x.suite.id === a.suite);
      const tasks = plan?.suite.tasks.filter((t) => t.examples);

      if (!plan || !tasks?.length || tasks.length > 30)
        throw Error("Choose a suite with 1–30 example tasks.");

      const suite = {
        ...plan.suite,
        tasks,
        scorer: "Example",
        rubric: "Every example must match its expected JSON output.",
        threshold: 1,
        variants: [
          {
            name: "Starting commit",
            description: "The commit pinned for each task",
          },
          { name: "HEAD · " + data.head.slice(0, 8), description: data.head },
        ],
      };

      launch(
        p,
        data,
        {
          id: randomUUID(),
          project: id,
          created: Date.now(),
          suite,
          revision: data.digest,
          source: "Calibration",
          trials: matrix(suite, 1),
        },
        { suite, definitions: new Map(), model: "" },
        0,
      );

      return list(p, data);
    }

    const problem = blocked(p, data);

    if (problem) throw Error(problem);

    if (EvalAction.guards.Rescore(a)) {
      const r = db.list(id).find((x) => x.id === a.id);
      const plan = data.plans.find((x) => x.suite.id === r?.suite.id);

      if (
        !r ||
        r.source !== "Live" ||
        !plan ||
        r.revision !== data.digest ||
        data.factory.sketchcastRunner ||
        !r.trials.some((t) => t.status === "Unscored")
      )
        throw Error(
          "Cannot rescore this evaluation with the current definition.",
        );
      launch(
        p,
        data,
        {
          ...r,
          trials: r.trials.map((t) =>
            t.status === "Unscored" ? { ...t, status: "Scoring" } : t,
          ),
        },
        { suite: r.suite, definitions: new Map(), model: plan.model },
        0,
      );
    } else {
      if (data.digest !== a.revision)
        throw Error("Benchmark changed. Refresh first.");

      if (a.simulation && !data.factory.sketchcastRunner)
        throw Error("This factory has no offline runner.");
      const selection = data.select(a);

      for (const variant of selection.suite.variants) {
        if (
          variant.model &&
          !store.state().providers.includes(variant.model.provider)
        )
          throw Error(
            "Provider unavailable for " +
              variant.name +
              ". Check your provider settings.",
          );
      }

      if (
        selection.suite.tasks.some((t) => t.examples) &&
        (!a.approveExamples || !examplesAllowed(data))
      )
        throw Error(
          "Review and approve the local example checks before launching.",
        );
      launch(
        p,
        data,
        {
          id: randomUUID(),
          project: id,
          created: Date.now(),
          suite: selection.suite,
          revision: data.digest,
          source: a.simulation ? "Simulation" : "Live",
          ...(a.omitSkills ? { omitSkills: true } : undefined),
          trials: matrix(selection.suite, a.reps),
        },
        selection,
        a.budget,
      );
    }

    return list(p, data);
  }

  return {
    request,
    close() {
      closed = true;

      for (const job of active.values()) job.abort.abort();
      db.close();
    },
  };
}
