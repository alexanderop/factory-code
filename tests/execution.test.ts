import { emptyBook } from "../shared/design.ts";
import { defaultThreads } from "../shared/triage.ts";
import { emptyModels } from "../shared/models.ts";
import { Effect, Exit, Scope } from "effect";
import { expect, it } from "vitest";
import { Project, Run, State } from "../shared/contracts.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { execution } from "../server/features/runs/execution.ts";

it("keeps immediate progress and ignores callbacks from a previous stage", async () => {
  const project = Project.make({
    id: "demo",
    name: "Demo",
    path: "/demo",
    branch: "main",
    revision: "one",
    problem: "",
    example: false,
    factory: null,
  });

  const state = State.make({
    models: emptyModels,
    threadSettings: defaultThreads,
    projects: [project],
    runs: [],
    environments: [],
    providers: ["codex"],
    starter: null,
    database: "",
    defaults: {
      root: "",
      factory: null,
      factoryRevision: "",
      revision: "",
      mode: "off",
      enabled: false,
      text: "",
      textProblem: "",
      problem: "",
    },
  });

  const factory = chatFactory("codex");
  const step = factory.steps[0];
  let previous: ((text: string) => void) | undefined;

  let current = Run.make({
    id: "thread",
    title: "Example",
    project: project.id,
    provider: "codex",
    model: "",
    branch: "test",
    cwd: "/checkout",
    base: "main",
    stage: "",
    status: "running",
    entries: [],
    diff: "",
    created: 1,
    updated: 1,
    archived: false,
    factory: {
      ...factory,
      steps: [
        { ...step, edges: [{ to: "verify", when: "" }] },
        { ...step, id: "verify" },
      ],
    },
  });

  const completed = Promise.withResolvers<Run>();
  const scope = Effect.runSync(Scope.make());

  try {
    const service = execution(
      {
        state: () => state,
        designBook: () => emptyBook,
        get: () => current,
        save: (run) => {
          current = run;

          if (run.status !== "running") completed.resolve(run);
        },
      },
      scope,
      {
        invoke: async (run, worker, task, signal, progress, target) => {
          expect(target).toBe(project.path);
          expect(run.cwd).toBe("/checkout");
          expect(worker.id).toBe("agent");
          expect(task).toBe("Answer the latest request.");
          expect(signal.aborted).toBe(false);

          if (run.stage === "chat") {
            previous = progress;
            progress("Investigating");

            return "Ready";
          }

          previous?.("Stale");
          progress("Verifying");

          return "Finished";
        },
        demo: async () => {
          throw Error("Unexpected example run");
        },
        changes: () => "+fixed",
      },
    );

    service.launch(current);
    const result = await completed.promise;
    expect(result).toMatchObject({ status: "completed", diff: "+fixed" });
    expect(result.entries.map((e) => e.text)).toEqual([
      "agent",
      "Investigating",
      "Ready",
      "agent",
      "Verifying",
      "Finished",
    ]);
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  }
});
