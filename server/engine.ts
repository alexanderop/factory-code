import { remoteRunner, runnerClient } from "./remote.ts";
import { cloudRunner } from "./cloud.ts";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { Effect, Context, Layer, Fiber, Schema, Scope } from "effect";
import {
  type Action,
  type HtmlCard,
  type Proposal,
  type Run,
  type Entry,
  type Edge,
  promptExample,
  permitted,
} from "../src/contracts.ts";
import { createGlobal, effective, writeInstructions } from "./defaults.ts";
import { checked } from "./html.ts";
import { editFactory } from "./studio.ts";
import { chatFactory } from "./factory.ts";
import { openStore, type Store } from "./store.ts";
import {
  agent,
  checkout,
  changes,
  demo,
  explain,
  inspect,
  initExample,
  type Agent,
} from "./workspace.ts";

class WorkerError extends Schema.TaggedError<WorkerError>()("WorkerError", {
  message: Schema.String,
}) {}
function entry(
  stage: string,
  kind: Entry["kind"],
  text: string,
  duration = 0,
): Entry {
  return { stage, kind, text, time: Date.now(), duration };
}
function append(run: Run, event: Entry, patch: Partial<Run> = {}): Run {
  return {
    ...run,
    ...patch,
    updated: Math.max(run.updated + 1, Date.now()),
    entries: [...run.entries, event],
  };
}

export function makeEngine(
  store: Store,
  scope: Scope.Scope,
  invoke: Agent = agent,
  tokens: ReadonlyMap<string, string> = new Map(),
) {
  const cloud = cloudRunner(store, scope);
  const remote = remoteRunner(store, scope, runnerClient(tokens));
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
      if (!active.has(id)) return;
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
    const foreman = factory.workers.find((w) => w.role === "foreman")!;
    let routes: readonly Edge[] = resuming
      ? factory.steps.find((s) => s.id === run.stage)!.edges
      : factory.start;
    for (let turn = 0; turn < 32; turn++) {
      let edge = routes[0];
      if (routes.some((e) => e.when)) {
        const gate = factory.steps.find((s) => s.id === run.stage)?.gate;
        const choice = yield* call((signal) =>
          invoke(
            run,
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
            reportActivity,
            target,
          ),
        );
        let matches: unknown;
        try {
          matches = JSON.parse(choice);
        } catch {
          matches = null;
        }
        if (
          !Array.isArray(matches) ||
          !matches.every(
            (n) => Number.isSafeInteger(n) && n >= 1 && n <= routes.length,
          )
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
        const index = routes.findIndex((_, i) => matches.includes(i + 1));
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
          : invoke(run, worker, task, signal, reportActivity, target),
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
    fiber.addObserver(() => active.delete(run.id));
    return run.id;
  }
  function act(action: Action, hostedId?: string): string {
    const { projects, runs, providers } = store.state();
    function project(id: string) {
      const p = projects.find((p) => p.id === id);
      if (!p) throw Error("Choose a project.");
      return p;
    }
    switch (action._tag) {
      case "ConnectRunner":
      case "BindRunner":
      case "DeleteRunner":
      case "CheckRunner":
      case "StartRunner":
      case "RefreshRunner":
        throw Error("Use the remote handler.");
      case "StartCloud":
      case "CheckCloud":
      case "RefreshCloud":
        throw Error("Use the asynchronous GitHub Actions handler.");
      case "AttachHtml": {
        const run = store.get(action.id);
        if (run.remote) throw Error("Add previews on the runner.");
        if (run.status === "running")
          throw Error("Wait for the current stage to finish.");
        const card = checked(action.card);
        store.save(
          append(run, { ...entry(run.stage, "html", card.title), card }),
        );
        return run.id;
      }
      case "Add": {
        if (!action.path.trim()) throw Error("Enter an absolute project path.");
        const path = action.path.trim().replace(/^~(?=\/)/, homedir());
        if (!path.startsWith("/"))
          throw Error("Enter an absolute project path.");
        const p = inspect(randomUUID(), resolve(path));
        const existing = projects.find((old) => old.path === p.path);
        if (existing) return existing.id;
        store.put(p);
        return p.id;
      }
      case "ReloadDefaults":
        store.reloadDefaults();
        return "";
      case "CreateGlobal":
      case "SaveDefaults": {
        const d = store.currentDefaults();
        if (action.revision !== d.revision) {
          store.reloadDefaults();
          throw Error(
            "Defaults changed. Copy your edits and reload before saving.",
          );
        }
        if (action._tag === "CreateGlobal") {
          try {
            createGlobal(d);
          } finally {
            store.reloadDefaults();
          }
          return "";
        }
        if (action.mode !== "off" && (!d.factory || d.factory.warning))
          throw Error(
            d.problem || d.factory?.warning || "Create a global factory first.",
          );
        if (action.enabled && (!action.text.trim() || d.textProblem))
          throw Error(
            d.textProblem ||
              "Enter instructions before enabling global CLAUDE.md.",
          );
        writeInstructions(d, action.text);
        store.reloadDefaults({ mode: action.mode, enabled: action.enabled });
        return "";
      }
      case "FactoryEdit": {
        if (action.id === "global") {
          const d = store.currentDefaults();
          try {
            if (d.problem) throw Error(d.problem);
            editFactory(d.root, action);
          } finally {
            store.reloadDefaults();
          }
          return action.id;
        }
        const p = project(action.id);
        try {
          editFactory(p.path, action);
        } finally {
          store.put(inspect(p.id, p.path, p.example));
        }
        return p.id;
      }
      case "Refresh": {
        const p = project(action.id);
        store.put(inspect(p.id, p.path, p.example));
        return p.id;
      }
      case "Remove": {
        const p = project(action.id);
        if (
          p.example ||
          runs.some(
            (r) =>
              r.project === p.id && ["running", "waiting"].includes(r.status),
          )
        )
          throw Error("Stop active runs first. The example is permanent.");
        store.remove(p.id);
        return "";
      }
      case "Start": {
        const prompt = action.prompt.trim();
        if (!prompt || prompt.length > 16000)
          throw Error("Enter a request up to 16,000 characters.");
        if (
          action.model &&
          !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,99}$/.test(action.model)
        )
          throw Error("Invalid model name.");
        if (action.from) {
          const prev = store.get(action.from);
          if (
            prev.project !== action.project ||
            prev.cloud ||
            prev.remote ||
            prev.provider === "example" ||
            ["running", "waiting"].includes(prev.status)
          )
            throw Error("This run cannot receive a follow-up.");
          return launch(
            append(prev, entry("", "request", prompt), {
              status: "running",
              archived: false,
              stage: "",
            }),
          );
        }
        const old = project(action.project),
          local = inspect(old.id, old.path, old.example),
          { project: current, instructions } = effective(
            local,
            store.currentDefaults(),
          ),
          offline = action.provider === "example",
          p = offline ? local : current;
        if (
          current.revision !== action.revision ||
          (p.problem && !(action.direct && p.factoryProblem === p.problem)) ||
          p.branch !== old.branch
        ) {
          store.put(local);
          throw Error(
            p.problem ||
              "Project changed. Review the refreshed settings before launching.",
          );
        }
        if (action.design && (offline || action.provider === "factory"))
          throw Error("Choose Codex or Claude Code to design a factory.");
        if (
          action.direct &&
          (offline || action.design || action.provider === "factory")
        )
          throw Error("Choose an agent for a direct thread.");
        if (
          !action.direct &&
          !action.design &&
          !hostedId &&
          !permitted(p.factory, "local")
        )
          throw Error(
            "Choose an allowed factory environment or a direct agent.",
          );
        if (!action.design && !action.direct && p.factory?.warning)
          throw Error(p.factory.warning);
        const factory =
          action.design || action.direct
            ? chatFactory(action.provider)
            : (p.factory ?? chatFactory(action.provider));
        if (action.provider === "example") {
          if (
            !p.example ||
            prompt !== promptExample ||
            !p.factory ||
            p.factory.start.some((e) => e.when) ||
            p.factory.steps.some((s) => s.edges.some((e) => e.when))
          )
            throw Error("Choose a real agent for custom requests.");
        } else {
          if (action.provider === "factory" && !p.factory)
            throw Error("No factory found.");
          const needed =
            action.provider === "factory"
              ? factory.workers.map((w) => w.provider)
              : [action.provider];
          for (const name of needed)
            if (!providers.includes(name))
              throw Error("Missing CLI for " + name);
        }
        const id = hostedId ?? randomUUID(),
          now = Date.now();
        const workspace = checkout(store.home, p, id);
        return launch({
          id,
          ...workspace,
          project: p.id,
          ...(action.design ? { design: action.design } : {}),
          inherited:
            action.design || action.direct ? false : (p.inherited ?? false),
          instructions: offline ? "" : instructions,
          instructionSource: p.instructionSource ?? "",
          provider: action.provider,
          model: action.model,
          title:
            action.provider === "example"
              ? "Fix duplicate todos"
              : prompt.split("\n")[0].slice(0, 64),
          stage: "",
          factory,
          entries: [entry("", "request", prompt)],
          created: now,
          updated: now,
          status: "running",
          diff: "",
          archived: false,
        });
      }
      case "Answer": {
        const run = store.get(action.id);
        if (run.remote) throw Error("Use the remote handler.");
        if (run.status !== "waiting" || run.updated !== action.version)
          throw Error("This approval is no longer pending.");
        const next = append(
          run,
          entry(
            run.stage,
            "answer",
            (action.approve ? "Approved" : "Rejected") +
              (action.note ? " · " + action.note : ""),
          ),
          { status: action.approve ? "running" : "cancelled" },
        );
        if (action.approve) return launch(next, true);
        store.save(next);
        return next.id;
      }
      case "Stop": {
        const run = store.get(action.id);
        if (run.remote) throw Error("Use the remote handler.");
        if (run.cloud) throw Error("Cancel the workflow on GitHub.");
        if (!["running", "waiting"].includes(run.status))
          throw Error("This run has already stopped.");
        store.save(
          append(run, entry(run.stage, "log", "Stopped by you."), {
            status: "cancelled",
          }),
        );
        const fiber = active.get(run.id);
        if (fiber) Effect.runFork(Fiber.interrupt(fiber));
        return run.id;
      }
      case "Rename": {
        const run = store.get(action.id);
        if (!action.title.trim()) throw Error("Enter a thread title.");
        store.save({ ...run, title: action.title.trim().slice(0, 100) });
        return run.id;
      }
      case "Archive": {
        const run = store.get(action.id);
        if (["running", "waiting"].includes(run.status))
          throw Error("Stop the run before archiving.");
        store.save({ ...run, archived: action.value });
        return "";
      }
    }
  }
  function initialize() {
    for (const p of store.state().projects) {
      if (!p.example) {
        try {
          const latest = inspect(p.id, p.path);
          if (
            latest.actionsRepo !== p.actionsRepo ||
            latest.revision !== (p.factoryRevision ?? p.revision) ||
            latest.factoryProblem !== p.factoryProblem
          )
            store.put(latest);
        } catch {
          /* Offline projects remain available in history. */
        }
      }
    }
    for (const run of store.state().runs)
      if (run.remote && run.status === "running") remote.watch(run.id);
      else if (run.cloud && run.status === "running") cloud.resume(run);
      else if (run.status === "running")
        store.save(
          append(
            run,
            entry(
              run.stage,
              "error",
              "Interrupted by server shutdown. Inspect the worktree before continuing.",
            ),
            { status: "interrupted" },
          ),
        );
    if (!store.state().projects.length) {
      const p = inspect("example", initExample(store.home), true);
      store.put(p);
      act({
        _tag: "Start",
        project: p.id,
        provider: "example",
        prompt: promptExample,
        from: "",
        model: "",
        revision: store.state().projects[0].revision,
      });
    }
  }
  async function handle(action: Action) {
    switch (action._tag) {
      case "StartCloud":
      case "CheckCloud":
      case "RefreshCloud":
        return cloud.handle(action);
      case "ConnectRunner":
      case "BindRunner":
      case "DeleteRunner":
      case "CheckRunner":
      case "StartRunner":
      case "RefreshRunner":
        return remote.handle(action);
      case "Answer":
      case "Stop":
        if (store.get(action.id).remote) return remote.handle(action);
    }
    return { id: act(action) };
  }
  return { store, act, initialize, cloud, handle };
}
export class Engine extends Context.Service<
  Engine,
  ReturnType<typeof makeEngine>
>()("Engine") {
  static layer = (
    home: string,
    tokens: ReadonlyMap<string, string> = new Map(),
  ) =>
    Layer.effect(
      Engine,
      Effect.gen(function* () {
        const store = yield* Effect.acquireRelease(
          Effect.sync(() => openStore(home)),
          (s) => Effect.sync(() => s.close()),
        );
        return makeEngine(store, yield* Effect.scope, agent, tokens);
      }),
    );
}
