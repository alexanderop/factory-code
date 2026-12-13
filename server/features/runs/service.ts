import type { Scope } from "effect";
import {
  Action,
  type Run,
  promptExample,
  permitted,
} from "../../../shared/contracts.ts";
import { append, entry, execution } from "./execution.ts";
import { checked } from "../../domain/cards.ts";
import { chatFactory } from "../../domain/chatFactory.ts";
import type { Store, ProjectFiles, Execution } from "../../ports.ts";
import type { cloudRunner } from "../cloud/service.ts";
import type { remoteRunner } from "../runner/service.ts";

const isCloudAction = Action.isAnyOf([
  "StartCloud",
  "CheckCloud",
  "RefreshCloud",
]);

const isRunnerAction = Action.isAnyOf([
  "ConnectRunner",
  "BindRunner",
  "DeleteRunner",
  "CheckRunner",
  "StartRunner",
  "RefreshRunner",
]);

const isRunControl = Action.isAnyOf(["Answer", "Stop"]);

export function runService(
  store: Store,
  scope: Scope.Scope,
  files: ProjectFiles,
  workers: Execution,
  cloud: ReturnType<typeof cloudRunner>,
  remote: ReturnType<typeof remoteRunner>,
) {
  const { launch, interrupt } = execution(store, scope, workers);

  const { inspect, createGlobal, writeInstructions, editFactory, effective } =
    files;

  function act(action: Action, hostedId?: string): string {
    const { projects, runs, providers } = store.state();

    function project(id: string) {
      const p = projects.find((p) => p.id === id);

      if (!p) throw Error("Choose a project.");

      return p;
    }

    function saveDefaults(
      action: Extract<Action, { _tag: "CreateGlobal" | "SaveDefaults" }>,
    ) {
      const d = store.currentDefaults();

      if (action.revision !== d.revision) {
        store.reloadDefaults();
        throw Error(
          "Defaults changed. Copy your edits and reload before saving.",
        );
      }

      if (Action.guards.CreateGlobal(action)) {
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

    function useRemote(): never {
      throw Error("Use the remote handler.");
    }

    function useCloud(): never {
      throw Error("Use the asynchronous GitHub Actions handler.");
    }

    return Action.match(action, {
      ConnectRunner: useRemote,
      BindRunner: useRemote,
      DeleteRunner: useRemote,
      CheckRunner: useRemote,
      StartRunner: useRemote,
      RefreshRunner: useRemote,
      StartCloud: useCloud,
      CheckCloud: useCloud,
      RefreshCloud: useCloud,
      AttachHtml: (action) => {
        const run = store.get(action.id);

        if (run.remote) throw Error("Add previews on the runner.");

        if (run.status === "running")
          throw Error("Wait for the current stage to finish.");
        const card = checked(action.card);
        store.save(
          append(run, { ...entry(run.stage, "html", card.title), card }),
        );

        return run.id;
      },

      Add: (action) => {
        if (!action.path.trim()) throw Error("Enter an absolute project path.");
        const p = inspect(crypto.randomUUID(), files.resolvePath(action.path));
        const existing = projects.find((old) => old.path === p.path);

        if (existing) return existing.id;
        store.put(p);

        return p.id;
      },

      ReloadDefaults: () => {
        store.reloadDefaults();

        return "";
      },
      CreateGlobal: saveDefaults,
      SaveDefaults: saveDefaults,
      FactoryEdit: (action) => {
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
      },

      Refresh: (action) => {
        const p = project(action.id);
        store.put(inspect(p.id, p.path, p.example));

        return p.id;
      },

      Remove: (action) => {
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
      },

      Start: (action) => {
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

        const id = hostedId ?? crypto.randomUUID(),
          now = Date.now();

        const workspace = files.checkout(p, id);

        const run: Run = {
          id,
          ...workspace,
          project: p.id,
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
        };

        return launch(action.design ? { ...run, design: action.design } : run);
      },

      Answer: (action) => {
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
      },

      Stop: (action) => {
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
        interrupt(action.id);

        return run.id;
      },

      Rename: (action) => {
        const run = store.get(action.id);

        if (!action.title.trim()) throw Error("Enter a thread title.");
        store.save({ ...run, title: action.title.trim().slice(0, 100) });

        return run.id;
      },

      Archive: (action) => {
        const run = store.get(action.id);

        if (["running", "waiting"].includes(run.status))
          throw Error("Stop the run before archiving.");
        store.save({ ...run, archived: action.value });

        return "";
      },
    });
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
      const p = inspect("example", files.example(), true);
      store.put(p);
      act(
        Action.cases.Start.make({
          project: p.id,
          provider: "example",
          prompt: promptExample,
          from: "",
          model: "",
          revision: store.state().projects[0].revision,
        }),
      );
    }
  }

  async function handle(action: Action) {
    if (isCloudAction(action)) return cloud.handle(action);

    if (
      isRunnerAction(action) ||
      (isRunControl(action) && store.get(action.id).remote)
    )
      return remote.handle(action);

    return { id: act(action) };
  }

  return { store, act, initialize, handle };
}

export type RunService = ReturnType<typeof runService>;
