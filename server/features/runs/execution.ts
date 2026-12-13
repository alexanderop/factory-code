import { Effect, Option, Fiber, Schema, type Scope } from "effect";
import type {
  HtmlCard,
  Proposal,
  Run,
  Entry,
  Edge,
  Worker,
} from "../../../shared/contracts.ts";
import { checked } from "../../domain/cards.ts";
import { explain } from "../../domain/errors.ts";
import type { Store, Execution } from "../../ports.ts";

const parseSelection = Schema.decodeOption(
  Schema.fromJsonString(Schema.Array(Schema.Int)),
);

class WorkerError extends Schema.TaggedError<WorkerError>()("WorkerError", {
  message: Schema.String,
}) {}

export function entry(
  stage: string,
  kind: Entry["kind"],
  text: string,
  duration = 0,
): Entry {
  return { stage, kind, text, time: Date.now(), duration };
}

export function append(run: Run, event: Entry, patch: Partial<Run> = {}): Run {
  return {
    ...run,
    ...patch,
    updated: Math.max(run.updated + 1, Date.now()),
    entries: [...run.entries, event],
  };
}

export function execution(
  store: Pick<Store, "get" | "save" | "state">,
  scope: Scope.Scope,
  { invoke, demo, changes }: Execution,
) {
  const active = new Map<string, Fiber.Fiber<void, never>>();

  const call = (task: (signal: AbortSignal) => Promise<string>) =>
    Effect.tryPromise({
      try: task,
      catch: (e) => new WorkerError({ message: explain(e) }),
    });

  const execute = Effect.fn("Factory.execute")(function* (
    id: string,
    resuming: boolean,
  ) {
    let run = store.get(id);
    const { factory } = run;

    const target =
      run.design === "global"
        ? store.state().defaults.root
        : store.state().projects.find((p) => p.id === run.project)!.path;

    const reportActivity = (
      line: string,
      card?: HtmlCard,
      proposal?: Proposal,
    ) => {
      const current = store.get(id);

      if (current.status !== "running") return;
      run = append(
        current,
        proposal
          ? { ...entry(current.stage, "proposal", proposal.summary), proposal }
          : card
            ? {
                ...entry(current.stage, "html", card.title),
                card: checked(card),
              }
            : entry(current.stage, "log", line),
      );
      store.save(run);
    };

    // A worker can report before forkIn returns. Limit progress to this
    // invocation so late callbacks cannot write into the next stage.
    async function invokeWorker(
      worker: Worker,
      task: string,
      signal: AbortSignal,
    ) {
      let reporting = true;

      try {
        return await invoke(
          run,
          worker,
          task,
          signal,
          (line, card, proposal) => {
            if (reporting && !signal.aborted)
              reportActivity(line, card, proposal);
          },
          target,
        );
      } finally {
        reporting = false;
      }
    }

    const foreman = factory.workers.find((w) => w.role === "foreman")!;

    let routes: readonly Edge[] = resuming
      ? factory.steps.find((s) => s.id === run.stage)!.edges
      : factory.start;

    for (let turn = 0; turn < 32; turn++) {
      let edge = routes[0];

      if (routes.some((e) => e.when)) {
        const gate = factory.steps.find((s) => s.id === run.stage)?.gate;

        const choice = yield* call((signal) =>
          invokeWorker(
            foreman,
            [
              "Evaluate the outgoing conditions for " +
                (run.stage || "start") +
                " in order, using the request, latest stage result and any gate answer. Do not execute tasks or modify files.",
              gate?.name
                ? "The latest human answer is for gate " + gate.name + "."
                : "",
              "Return ONLY a JSON array of matching route numbers. The earliest match wins. Use [] if none match. For example, [2] means the second route.",
              ...routes.map((e, i) => i + 1 + ". " + e.to + " when " + e.when),
            ]
              .filter(Boolean)
              .join("\n"),
            signal,
          ),
        );

        const matches = parseSelection(choice);

        if (
          Option.isNone(matches) ||
          !matches.value.every((n) => n >= 1 && n <= routes.length)
        )
          return yield* Effect.fail(
            new WorkerError({
              message:
                "Invalid route selection at " +
                (run.stage || "start") +
                ": " +
                choice.slice(0, 200),
            }),
          );
        const index = routes.findIndex((_, i) => matches.value.includes(i + 1));

        if (index < 0)
          return yield* Effect.fail(
            new WorkerError({
              message:
                "No route matched at " +
                (run.stage || "start") +
                ". Check the ordered conditions.",
            }),
          );
        edge = routes[index];
        run = append(run, {
          ...entry(
            run.stage,
            "route",
            (run.stage || "start") + " → " + edge.to + " · " + edge.when,
          ),
          decision: { index, ...edge },
        });
        store.save(run);
      }

      if (edge.to === "end") {
        store.save({
          ...run,
          status: "completed",
          updated: Math.max(run.updated + 1, Date.now()),
        });

        return;
      }

      const step = factory.steps.find((s) => s.id === edge.to)!;
      const worker = factory.workers.find((w) => w.id === step.worker)!;
      run = append(run, entry(step.id, "running", worker.id), {
        stage: step.id,
      });
      store.save(run);
      const started = Date.now();

      const task = [
        step.prompt,
        step.inputs && "Inputs: " + step.inputs,
        step.outputs && "Report: " + step.outputs,
      ]
        .filter(Boolean)
        .join("\n");

      const report = yield* call((signal) =>
        run.provider === "example"
          ? demo(run, step, signal)
          : invokeWorker(worker, task, signal),
      );

      run = store.get(id);

      if (!report.trim())
        return yield* Effect.fail(
          new WorkerError({ message: "The worker returned no report." }),
        );
      run = append(
        run,
        entry(step.id, "result", report, Date.now() - started),
        { diff: changes(run) },
      );
      store.save(run);

      if (step.gate) {
        store.save(
          append(run, entry(step.id, "gate", step.gate.question), {
            status: "waiting",
          }),
        );

        return;
      }

      routes = step.edges;
    }

    return yield* Effect.fail(
      new WorkerError({
        message: "Reached 32 transitions. Check the blueprint for a loop.",
      }),
    );
  });

  function launch(run: Run, resume = false) {
    store.save(run);

    const work = execute(run.id, resume).pipe(
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          const latest = store.get(run.id);

          if (latest.status !== "running") return;
          let diff = latest.diff;

          try {
            diff = changes(latest);
          } catch {}

          store.save(
            append(
              latest,
              entry(latest.stage, "error", String(cause).slice(0, 2400)),
              { status: "failed", diff },
            ),
          );
        }),
      ),
    );

    const fiber = Effect.runSync(Effect.forkIn(work, scope));
    active.set(run.id, fiber);
    fiber.addObserver(() => {
      if (active.get(run.id) === fiber) active.delete(run.id);
    });

    return run.id;
  }

  function interrupt(id: string) {
    const fiber = active.get(id);

    if (fiber) Effect.runFork(Fiber.interrupt(fiber));
  }

  return { launch, interrupt };
}
