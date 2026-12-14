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
  capture: (a: Extract<EvalAction, { _tag: "Capture" }>) => void;
};

interface EvaluationPorts {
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

    if (sketchcast)
      for (const plan of data.plans)
        try {
          runs.push(...imported(p.path, p, plan.suite, issues));
        } catch (e) {
          issues.push(explain(e));
        }

    return {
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

    const save = (i: number, trial: Trial) => {
      if (closed || signal.aborted) return;
      job.record = { ...job.record, trials: job.record.trials.with(i, trial) };
      db.save(job.record);
    };

    async function trial(i: number) {
      const t = job.record.trials[i];

      if (!pending(t)) return;
      signal.throwIfAborted();
      const current = project(p.id);

      if (benchmarks(current).digest !== data.digest || blocked(current, data))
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

    if (EvalAction.guards.Capture(a)) {
      if (data.digest !== a.revision)
        throw Error("The suite changed. Reload before saving.");
      data.capture(a);

      return list(p, benchmarks(p));
    }

    const problem = blocked(p, data);

    if (problem) throw Error(problem);

    if (EvalAction.guards.Rescore(a)) {
      const r = db.list(id).find((x) => x.id === a.id);
      const plan = data.plans.find((x) => x.suite.id === r?.suite.id);

      if (
        !r ||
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
