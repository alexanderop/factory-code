import { terminals } from "../server/adapters/terminal.ts";
import { trackAgent } from "../server/adapters/listeners.ts";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  factoryProgress,
  retryTarget,
  visibleStatus,
} from "../shared/factoryRun.ts";
import { DailyChange, workspaceDefaults } from "../shared/daily.ts";
import { goalAction } from "../shared/goals.ts";
import { handoff } from "../server/domain/handoff.ts";
import { RewindPlan } from "../shared/rewind.ts";
import { rewindFiles } from "../server/adapters/rewind.ts";
import { transcripts } from "../server/features/runs/context.ts";
import { branchPoint } from "../shared/forks.ts";
import { groupKey, Receipt } from "../shared/sidebar.ts";
import { defaultProfile, projectImpact } from "../shared/projectManagement.ts";
import { MoveTarget, workspaceStamp } from "../shared/relocation.ts";
import { FileRequest } from "../shared/files.ts";
import { pullDiscovery } from "../server/adapters/pullDiscovery.ts";
import { linkedPulls } from "../shared/linkedPulls.ts";
import { uploads } from "../server/adapters/uploads.ts";
import { publish } from "../server/features/runs/publication.ts";
import { GitRequest, Publication } from "../shared/git.ts";
import { describe, it, expect, afterEach } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  realpathSync,
  renameSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  cpSync,
} from "node:fs";
import { Effect, Exit, Scope, Schema } from "effect";
import type { Agent } from "../server/ports.ts";
import { makeEngine } from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
import { defaultHome, openStore } from "../server/adapters/sqlite.ts";
import { initExample, demo, startFixture, promptExample } from "./example.ts";
import { git, inspect } from "../server/adapters/workspace.ts";
import { readFactory } from "../server/adapters/projects/factory.ts";
import {
  Action,
  QueueChange,
  SteeringInput,
  type Run,
} from "../shared/contracts.ts";

const cleanup: (() => void)[] = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function temporary() {
  const folder = mkdtempSync(join(tmpdir(), "factory-code-test-"));
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }));

  return folder;
}

function boot(folder: string, agent?: Agent) {
  const store = openStore(folder, ["codex"]),
    scope = Effect.runSync(Scope.make());

  const adapters = localAdapters(store.home, new Map(), agent);

  const engine = makeEngine(
    { store, ...adapters, workers: { ...adapters.workers, demo } },
    scope,
  );

  let open = true;

  function close() {
    if (!open) return;
    open = false;
    Effect.runSync(Scope.close(scope, Exit.void));
    store.close();
  }

  cleanup.push(close);
  engine.initialize();
  startFixture(engine, folder);

  return { ...engine, close };
}

function until(
  engine: ReturnType<typeof boot>,
  status: Run["status"],
  id = engine.store.state().runs[0].id,
) {
  return new Promise<Run>((ok, fail) => {
    const timer = setTimeout(() => {
      unsubscribe();
      fail(Error(JSON.stringify(engine.store.get(id).entries)));
    }, 4000);

    function check() {
      const r = engine.store.get(id);

      if (r.status === status) {
        clearTimeout(timer);
        unsubscribe();
        ok(r);
      }
    }

    const unsubscribe = engine.store.subscribe(check);
    check();
  });
}

describe("legacy example repositories", () => {
  function legacy(withRealWork: boolean) {
    const home = temporary();
    const store = openStore(home, []);
    const folder = initExample(home);
    const project = inspect("example", folder, true);
    store.put(project);

    const run: Run = {
      project: project.id,
      id: "automatic",
      provider: "example",
      title: promptExample,
      model: "",
      branch: "topic",
      cwd: folder,
      base: "",
      status: "waiting",
      stage: "review",
      diff: "",
      archived: false,
      created: 1,
      updated: 1,
      factory: project.factory!,
      entries: [],
    };

    store.save(run);

    if (withRealWork)
      store.save({
        ...run,
        id: "user",
        provider: "codex",
        title: "Real work",
        status: "completed",
      });
    store.close();

    return { home, folder };
  }

  it("retires the seeded approval but keeps files available to add as a regular project", () => {
    const { home, folder } = legacy(false);
    const store = openStore(home, []);
    cleanup.push(() => store.close());
    expect(store.state().projects).toEqual([]);
    expect(store.state().runs).toEqual([]);
    expect(() => store.get("automatic")).toThrow("Unknown thread");
    store.put(inspect("manual", folder));
    expect(store.state().projects.map((p) => p.id)).toEqual(["manual"]);
    expect(store.state().runs).toEqual([]);
  });

  it("keeps a user's threads in the old example project across restarts", () => {
    const { home } = legacy(true);

    for (let i = 0; i < 2; i++) {
      const store = openStore(home, []);

      try {
        expect(store.state().projects).toMatchObject([
          { id: "example", example: false },
        ]);
        expect(store.state().runs.map((r) => r.title)).toEqual(["Real work"]);
      } finally {
        store.close();
      }
    }
  });
});

describe("factory execution", () => {
  const currency = {
    header: "Currency",
    decisionKey: "invoice.currency",
    question: "Which currency?",
    options: [{ label: "USD", description: "" }],
    multiple: false,
    custom: true,
  };

  async function startPStack(engine: ReturnType<typeof boot>) {
    await until(engine, "waiting");

    const {
      projects: [project],
      pstack,
    } = engine.store.state();

    return engine.act(
      Action.cases.Start.make({
        project: project.id,
        revision: project.revision,
        prompt: "Invoice export",
        provider: "codex",
        model: "",
        from: "",
        factorySelection: {
          source: "pstack",
          revision: pstack!.builtIn!.revision,
        },
      }),
    );
  }

  function respond(run: Run) {
    return Action.cases.ReplyQuestion.make({
      id: run.id,
      key: run.questions![0].key,
      version: run.updated,
      token: "",
      mode: "reply",
      answers: [{ choices: [0], text: "Round down", attachments: [] }],
    });
  }

  it("resumes decisions after restart before approval and routes checked reports without a foreman", async () => {
    const home = temporary();
    const calls: string[] = [];

    const agent: Agent = async (...args) => {
      const [run, worker, task] = args;
      calls.push(worker.role === "foreman" ? "foreman" : run.stage);

      if (run.stage === "feature") {
        args[8]?.ask?.([{ ...currency, question: "Which monetary unit?" }]);

        if (!task.includes("Round down")) return "Waiting";
      }

      const result = new Map([
        ["intake", "feature"],
        ["feature", "public_api"],
        ["verify", "passed"],
        ["review", "passed"],
      ]).get(run.stage);

      return result
        ? "Evidence for " + run.stage + "\nPSTACK_OUTCOME=" + result
        : "Done";
    };

    const first = boot(home, agent);
    const id = await startPStack(first);
    const pending = await until(first, "waiting", id);
    expect(pending.execution?.phase).toBe("input");
    expect(pending.attention?.kind).toBe("question");
    expect(() =>
      first.act(
        Action.cases.Answer.make({
          id,
          version: pending.updated,
          approve: true,
          note: "",
        }),
      ),
    ).toThrow();
    first.close();
    const engine = boot(home, agent);
    await engine.handle(respond(pending));
    const gate = await until(engine, "waiting", id);
    expect(gate.stage).toBe("approve");
    expect(gate.questions).toHaveLength(0);
    expect(gate.entries.find((e) => e.stageAnswer)?.text).toContain(
      "USD, Round down",
    );
    await expect(engine.handle(respond(pending))).rejects.toThrow();
    engine.act(
      Action.cases.Answer.make({
        id,
        version: gate.updated,
        approve: true,
        note: "",
      }),
    );
    const done = await until(engine, "completed", id);
    expect(calls).toEqual([
      "intake",
      "feature",
      "feature",
      "approve",
      "build",
      "verify",
      "review",
      "deliver",
    ]);
    expect(done.entries.filter((e) => e.kind === "request")).toHaveLength(1);
    expect(done.entries.some((e) => e.text.includes("PSTACK_OUTCOME"))).toBe(
      false,
    );
  });

  it("uses early answers once, retires optional prompts and leaves no questions after rejection", async () => {
    const ready = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<string>();
    const calls: string[] = [];

    const engine = boot(temporary(), async (...args) => {
      const [run, , task] = args;
      calls.push(run.stage);

      if (run.stage === "intake") {
        args[8]?.ask?.([currency]);

        if (!task.includes("Round down")) {
          ready.resolve();

          return finish.promise;
        }

        args[8]?.ask?.(
          [{ ...currency, decisionKey: "extras" }],
          undefined,
          true,
        );

        return "Design\nPSTACK_OUTCOME=feature";
      }

      return "Public\nPSTACK_OUTCOME=public_api";
    });

    const id = await startPStack(engine);
    await ready.promise;
    await engine.handle(respond(engine.store.get(id)));
    finish.resolve("Premature\nPSTACK_OUTCOME=blocked");
    const gate = await until(engine, "waiting", id);
    expect(calls).toEqual(["intake", "intake", "feature", "approve"]);
    expect(gate.questions).toHaveLength(0);
    const progress = factoryProgress(gate.factory, gate);
    expect(progress.trail.map(progress.visitStatus)).toEqual([
      "answered",
      "completed",
      "completed",
      "waiting",
    ]);
    engine.act(
      Action.cases.Answer.make({
        id,
        version: gate.updated,
        approve: false,
        note: "Pause",
      }),
    );
    const rejected = engine.store.get(id);
    expect(rejected.questions).toHaveLength(0);
    const stopped = factoryProgress(rejected.factory, rejected);
    expect(stopped.trail.map(stopped.visitStatus)).toEqual([
      "answered",
      "completed",
      "completed",
      "cancelled",
    ]);
  });

  it.each([
    ["reproduce", "reproduced_local", "deliver"],
    ["contract", "baseline_passed", "deliver"],
    ["contract", "missing_baseline", "blocked"],
    ["reproduce", "unconfirmed", "blocked"],
    ["feature", "internal_low_risk", "deliver"],
  ] as const)(
    "follows the intake model to %s with %s",
    async (playbook, outcome, end) => {
      const calls: string[] = [];

      const engine = boot(temporary(), async (run, worker) => {
        if (worker.role === "foreman") throw Error("Unexpected route call");
        calls.push(run.stage);

        if (run.stage === "intake") return "Chosen\nPSTACK_OUTCOME=" + playbook;

        if (run.stage === playbook)
          return "Evidence\nPSTACK_OUTCOME=" + outcome;

        if (run.stage === "verify" || run.stage === "review")
          return "Checks passed\nPSTACK_OUTCOME=passed";

        return "Report";
      });

      const id = await startPStack(engine);
      const done = await until(engine, "completed", id);
      expect(calls).toEqual([
        "intake",
        playbook,
        ...(end === "deliver" ? ["build", "verify", "review"] : []),
        end,
      ]);
      const progress = factoryProgress(done.factory, done);
      expect(progress.status(progress.stage!)).toBe(
        end === "blocked" ? "blocked" : "completed",
      );
    },
  );

  it("waits for all required sets, then stops cleanly without a stale reply", async () => {
    const engine = boot(temporary(), async (...args) => {
      args[8]?.ask?.([currency]);
      args[8]?.ask?.([
        { ...currency, decisionKey: "address", question: "Include address?" },
      ]);

      return "Pending";
    });

    const id = await startPStack(engine);
    const run = await until(engine, "waiting", id);
    expect(run.questions).toHaveLength(2);
    await engine.handle(respond(run));
    const remaining = engine.store.get(id);
    expect(remaining.questions).toHaveLength(1);
    expect(remaining.status).toBe("waiting");
    engine.act(Action.cases.Stop.make({ id }));
    expect(engine.store.get(id).questions).toHaveLength(0);
    await expect(engine.handle(respond(remaining))).rejects.toThrow();
  });

  it.each([
    ["public_api", "internal_low_risk"],
    ["internal_low_risk", "public_api"],
    ["internal_low_risk", "internal_low_risk"],
  ])(
    "holds conflicting feature outcomes %s then %s for review",
    async (a, b) => {
      const engine = boot(temporary(), async (run, worker) => {
        if (worker.role === "foreman")
          throw Error("A second classification cannot confer approval");

        if (run.stage === "intake") return "Invoice\nPSTACK_OUTCOME=feature";

        if (run.stage === "feature")
          return "Add an export\nPSTACK_OUTCOME=" + a + "\nPSTACK_OUTCOME=" + b;

        return "Review this plan";
      });

      const run = await until(engine, "waiting", await startPStack(engine));
      expect(run.stage).toBe("approve");
      expect(
        run.entries.some(
          (e) => e.stage === "build" || e.text.includes("PSTACK_OUTCOME"),
        ),
      ).toBe(false);
    },
  );

  it("promotes a single optional decision, retaining its draft and expiring the others", async () => {
    const engine = boot(temporary(), async (...args) => {
      const ask = args[8]!.ask!;
      ask(
        [
          { ...currency, decisionKey: "address", question: "Include address?" },
          currency,
        ],
        undefined,
        true,
      );
      ask([currency]);
      ask([currency], undefined, true);

      return "Incomplete\nPSTACK_OUTCOME=feature";
    });

    const run = await until(engine, "waiting", await startPStack(engine));
    expect(run.questions).toHaveLength(1);
    expect(run.questions?.[0]).toMatchObject({
      stageInput: "required",
      items: [currency],
    });
    expect(run.questions?.[0].draftIds?.[0]).toMatch(/\/1$/);
    expect(run.attention?.kind).toBe("question");
    expect(run.stage).toBe("intake");
  });

  it("rejects a required question that replaces the choices in an open draft", async () => {
    const engine = boot(temporary(), async (...args) => {
      const ask = args[8]!.ask!;
      ask([currency], undefined, true);

      const changed = {
        ...currency,
        options: [{ label: "EUR", description: "" }],
      };

      expect(() => ask([changed])).toThrow(/answers changed/);

      return "Done\nPSTACK_OUTCOME=feature";
    });

    const run = await until(engine, "failed", await startPStack(engine));
    expect(run.stage).toBe("intake");
    expect(run.entries.at(-1)?.text).toMatch(/answers changed/);
    expect(retryTarget(run)?.kind).toBe("worker");
  });

  it("retains two scoped answers through approval and replays only the matching native choice", async () => {
    const engine = boot(temporary(), async (...args) => {
      const [run, , task] = args;
      const ask = args[8]!.ask!;
      const { decisionKey: _, ...item } = currency;

      const report = {
        ...item,
        header: "Report",
        options: [{ label: "EUR", description: "" }],
      };

      if (run.stage === "intake") {
        if (!task.includes("USD")) ask([item, report]);

        return "Invoice\nPSTACK_OUTCOME=feature";
      }

      if (run.stage === "feature") {
        expect(
          ask([{ ...item, decisionKey: "price.currency" }]).receipt,
        ).toContain("already answered");
        const response = Promise.withResolvers<unknown>();
        ask([report, item], async (values) => response.resolve(values));
        expect(await response.promise).toEqual([
          { values: ["EUR"], files: [] },
          { values: ["USD"], files: [] },
        ]);

        return "Public\nPSTACK_OUTCOME=public_api";
      }

      return "Review";
    });

    const id = await startPStack(engine);
    const input = await until(engine, "waiting", id);
    const answer = { choices: [0], text: "", attachments: [] };
    await engine.handle({ ...respond(input), answers: [answer, answer] });
    const gate = await until(engine, "waiting", id);
    expect(gate.stage).toBe("approve");
    const saved = gate.entries.find((e) => e.stageAnswer);
    expect(saved?.text).toContain(
      "Currency · Which currency?\nUSD\n\nReport · Which currency?\nEUR",
    );
    expect(saved?.stageAnswer?.decisions).toMatchObject([
      { header: "Currency", choices: ["USD"] },
      { header: "Report", choices: ["EUR"] },
    ]);
  });

  it.each(["overflow", "collision"])(
    "rejects required input %s even if the provider swallows the error",
    async (reason) => {
      const engine = boot(temporary(), async (...args) => {
        const ask = args[8]!.ask!;

        if (reason === "overflow") {
          for (let i = 0; i < 12; i++)
            ask([
              {
                ...currency,
                question: "Which account " + i + "?",
                decisionKey: "account." + i,
              },
            ]);
          expect(() => ask([currency])).toThrow(/12 sets/);
        } else
          expect(() =>
            ask([currency, { ...currency, question: "Include tax?" }]),
          ).toThrow(/Duplicate/);

        return "Premature\nPSTACK_OUTCOME=feature";
      });

      const run = await until(engine, "failed", await startPStack(engine));
      expect(run.stage).toBe("intake");
      expect(run.entries.at(-1)?.text).toMatch(/12 sets|Duplicate question/);
      expect(retryTarget(run)?.kind).toBe("worker");
    },
  );

  it("reviews a partial Intake reply even when Feature reports a low-risk plan", async () => {
    const engine = boot(temporary(), async (...args) => {
      const [run, , task] = args;

      if (run.stage === "intake") {
        if (!task.includes("Round down")) args[8]!.ask!([currency]);

        return "Design\nPSTACK_OUTCOME=feature";
      }

      if (run.stage === "feature")
        return "Internal\nPSTACK_OUTCOME=internal_low_risk";

      expect(args[8]?.ask).toBeUndefined();

      return "Review rounding scope";
    });

    const id = await startPStack(engine);
    const input = await until(engine, "waiting", id);
    await engine.handle(respond(input));
    const gate = await until(engine, "waiting", id);
    expect(gate.stage).toBe("approve");
    expect(gate.entries.some((e) => e.stage === "build")).toBe(false);
  });

  it("requires explicit contract review before a written reply can relax refactoring scope", async () => {
    const engine = boot(temporary(), async (...args) => {
      const [run, , task] = args;

      if (run.stage === "intake")
        return "Preserve behavior\nPSTACK_OUTCOME=contract";

      if (run.stage === "contract") {
        if (!task.includes("Existing fields"))
          args[8]!.ask!([
            {
              ...currency,
              question: "May accessors change?",
              decisionKey: "accessors",
            },
          ]);

        return "Assume stable inputs\nPSTACK_OUTCOME=baseline_passed";
      }

      return "Getter reads would change";
    });

    const id = await startPStack(engine);
    const input = await until(engine, "waiting", id);
    await engine.handle({
      ...respond(input),
      answers: [{ choices: [], text: "Existing fields", attachments: [] }],
    });
    const gate = await until(engine, "waiting", id);
    expect(gate.stage).toBe("approve");
    expect(gate.entries.at(-1)?.text).toMatch(/behavior contract/);
    expect(gate.entries.some((e) => e.stage === "build")).toBe(false);
  });

  it("rejects edits made by an investigation and keeps the local evidence", async () => {
    const engine = boot(temporary(), async (run) => {
      if (run.stage === "intake")
        return "Explain only\nPSTACK_OUTCOME=investigation";
      writeFileSync(join(run.cwd, "unexpected.txt"), "unexpected change");

      return "Done";
    });

    const failed = await until(engine, "failed", await startPStack(engine));
    expect(failed.entries.at(-1)?.text).toMatch(/denied unexpected.txt/);
    expect(failed.diff).toContain("unexpected change");
    expect(retryTarget(failed)).toBeUndefined();
  });

  it("binds a written clarification to the approved plan through Build without asking twice", async () => {
    const engine = boot(temporary(), async (...args) => {
      const [run, , task] = args;
      const ask = args[8]?.ask;

      if (run.stage === "intake") return "Feature\nPSTACK_OUTCOME=feature";

      if (run.stage === "feature") {
        if (!task.includes("Existing rows")) ask!([currency]);
        else expect(ask).toBeUndefined();

        return "Internal\nPSTACK_OUTCOME=internal_low_risk";
      }

      if (run.stage === "approve") {
        expect(ask).toBeUndefined();

        return "Recommend USD, no tax";
      }

      if (run.stage === "build") {
        expect(task).toContain("Recommend USD, no tax");
        expect(task).toContain("Approved · Include shipping");
        expect(ask!([currency]).receipt).toContain("Use the approved plan");

        return "Built";
      }

      if (run.stage === "deliver") return "Invoice added";

      return "Checks passed (`PSTACK_OUTCOME=passed`)\nPSTACK_OUTCOME=passed";
    });

    const id = await startPStack(engine);
    const input = await until(engine, "waiting", id);
    await engine.handle({
      ...respond(input),
      answers: [{ choices: [], text: "Existing rows", attachments: [] }],
    });
    const gate = await until(engine, "waiting", id);
    expect(gate.stage).toBe("approve");
    engine.act(
      Action.cases.Answer.make({
        id,
        approve: true,
        note: "Include shipping",
        version: gate.updated,
      }),
    );
    const run = await until(engine, "completed", id);
    expect(run.entries.filter((e) => e.stageAnswer)).toHaveLength(1);
    expect(run.entries.some((e) => e.text.includes("PSTACK_OUTCOME"))).toBe(
      false,
    );
  });

  it("recovers a malformed verification outcome by retrying Verify without repeating Build", async () => {
    let checks = 0;

    const engine = boot(temporary(), async (run, worker) => {
      if (worker.role === "foreman") return "[]";

      if (run.stage === "intake") return "Bug\nPSTACK_OUTCOME=reproduce";

      if (run.stage === "reproduce")
        return "Reproduced\nPSTACK_OUTCOME=reproduced_local";

      if (run.stage === "verify" && !checks++)
        return "Evidence\nPSTACK_OUTCOME=pass";

      if (run.stage === "verify" || run.stage === "review")
        return "Evidence\nPSTACK_OUTCOME=passed";

      return "Done";
    });

    const id = await startPStack(engine);
    const failed = await until(engine, "failed", id);
    expect(failed.entries.at(-1)?.text).toMatch(/no usable outcome/);
    expect(retryTarget(failed)?.kind).toBe("worker");
    engine.act(Action.cases.RetryFactory.make({ id, version: failed.updated }));
    const done = await until(engine, "completed", id);
    expect(
      done.entries.filter((e) => e.stage === "build" && e.kind === "running"),
    ).toHaveLength(1);
    expect(checks).toBe(2);
  });

  it("requires plan approval when a fallback feature report lacks a low-risk classification", async () => {
    const engine = boot(temporary(), async (run, worker) => {
      if (worker.role === "foreman") return "[3]";

      if (run.stage === "intake") return "Feature\nPSTACK_OUTCOME=feature";

      return "Export a public API\nPSTACK_OUTCOME=unknown";
    });

    const id = await startPStack(engine);
    const gate = await until(engine, "waiting", id);
    expect(gate.stage).toBe("approve");
    expect(gate.entries.some((e) => e.stage === "build")).toBe(false);
  });

  it("pins PStack per project, checks revisions and snapshots an approved rework loop", async () => {
    const home = temporary();
    const calls: string[] = [];
    let verification = 0;

    const engine = boot(home, async (run, worker) => {
      if (worker.role !== "foreman") {
        calls.push(run.stage);

        return "Worker report for " + run.stage;
      }

      const target = new Map([
        ["intake", "feature"],
        ["feature", "approve"],
        ["verify", verification === 0 ? "build" : "review"],
        ["review", "deliver"],
      ]).get(run.stage);

      if (run.stage === "verify") verification++;
      const step = run.factory.steps.find((s) => s.id === run.stage);
      const index = step?.edges.findIndex((edge) => edge.to === target) ?? -1;

      return JSON.stringify([index + 1]);
    });

    const demo = await until(engine, "waiting");
    const { projects, defaults, pstack } = engine.store.state();
    const project = projects[0];

    const choice = Action.cases.ProjectWorkflow.make({
      project: project.id,
      choice: "pstack",
      revision: defaults.revision,
    });

    engine.act(choice);
    expect(() => engine.act({ ...choice, choice: null })).toThrow(/changed/);

    const start = Action.cases.Start.make({
      project: project.id,
      revision: project.revision,
      prompt: "Design a new capability",
      provider: "codex",
      model: "selected",
      effort: "high",
      from: "",
      factorySelection: {
        source: "pstack",
        revision: pstack!.builtIn!.revision,
      },
    });

    expect(() =>
      engine.act({
        ...start,
        factorySelection: { source: "pstack", revision: "stale" },
      }),
    ).toThrow(/changed/);
    expect(() => engine.act({ ...start, direct: true })).toThrow(/unavailable/);
    expect(engine.store.state().runs).toHaveLength(1);
    const id = engine.act(start);
    const gate = await until(engine, "waiting", id);
    expect(calls).toEqual(["intake", "feature", "approve"]);
    expect(gate.factory.builtIn?.id).toBe("pstack");
    expect(gate.factory.warning).toBe("");
    expect(
      gate.factory.workers.find((w) => w.id === "builder")?.body,
    ).toContain("principle-type-system-discipline");
    expect(
      gate.factory.workers.find((w) => w.id === "foreman")?.body,
    ).not.toContain("principle-type-system-discipline");
    expect(engine.store.get(demo.id).factory).toEqual(project.factory);
    engine.act(
      Action.cases.Answer.make({
        id,
        version: gate.updated,
        approve: true,
        note: "Proceed",
      }),
    );
    const done = await until(engine, "completed", id);
    expect(calls).toEqual([
      "intake",
      "feature",
      "approve",
      "build",
      "verify",
      "build",
      "verify",
      "review",
      "deliver",
    ]);
    expect(
      done.entries
        .filter((e) => e.kind === "result")
        .every(
          (e) => e.agent?.model === "selected" && e.agent.effort === "high",
        ),
    ).toBe(true);
    engine.close();

    const reopened = boot(home);
    const saved = reopened.store.currentDefaults();
    expect(saved.factories?.[project.id]).toBe("pstack");
    reopened.act({ ...choice, choice: null, revision: saved.revision });
    expect(
      reopened.store.currentDefaults().factories?.[project.id],
    ).toBeUndefined();
    expect(reopened.store.get(id).factory).toEqual(gate.factory);
    expect(reopened.store.state().projects[0].factory).toEqual(project.factory);
  });

  it("keeps a rejected PStack operation behind its human gate", async () => {
    const calls: string[] = [];

    const engine = boot(temporary(), async (run, worker) => {
      if (worker.role === "foreman")
        return run.stage === "intake" ? "[5]" : "[2]";
      calls.push(run.stage);

      return "Check authority";
    });

    await until(engine, "waiting");
    const { projects, pstack } = engine.store.state();

    const id = engine.act(
      Action.cases.Start.make({
        project: projects[0].id,
        revision: projects[0].revision,
        prompt: "Open a PR",
        provider: "factory",
        model: "",
        from: "",
        factorySelection: {
          source: "pstack",
          revision: pstack!.builtIn!.revision,
        },
      }),
    );

    const gate = await until(engine, "waiting", id);
    expect(gate.stage).toBe("confirm");
    engine.act(
      Action.cases.Answer.make({
        id,
        version: gate.updated,
        approve: false,
        note: "Stop",
      }),
    );
    expect(engine.store.get(id).status).toBe("cancelled");
    expect(calls).toEqual(["intake", "operations", "confirm"]);
  });

  it("checks drafts and refuses stale writes without changing run snapshots", async () => {
    const engine = boot(temporary());
    const run = await until(engine, "waiting");
    const project = engine.store.state().projects[0];
    const file = join(project.path, run.factory.path);
    const source = run.factory.source;

    const cmd = Action.cases.FactoryEdit.make({
      id: project.id,
      revision: project.revision,
      source: source.replace("Run the verification suite?", "Verify now?"),
      save: true,
    });

    expect(() =>
      engine.act({ ...cmd, source: source.replace("to: fix", "to: missing") }),
    ).toThrow(/Unknown stage/);
    expect(readFileSync(file, "utf8")).toEqual(source);
    engine.act({ ...cmd, save: false });
    writeFileSync(file, source + "\n# local edit");
    expect(() => engine.act(cmd)).toThrow(/changed on disk/);
    expect(readFileSync(file, "utf8")).toBe(source + "\n# local edit");
    expect(engine.store.get(run.id)).toEqual(run);
  });
  it("preserves the original SQLite history and worktree paths after the rename", async () => {
    const user = temporary();
    expect(defaultHome(user)).toBe(join(user, ".factory-code"));
    const legacy = join(user, ".foundry-local");
    const first = boot(legacy);
    const run = await until(first, "waiting");
    first.close();
    const original = join(legacy, "foundry.sqlite");
    renameSync(join(legacy, "factory-code.sqlite"), original);
    const reopened = boot(defaultHome(user));
    expect(reopened.store.state().database).toBe(original);
    expect(reopened.store.get(run.id)).toEqual(run);
  });
  it("checkpoints at the gate and resumes only once after restarting SQLite", async () => {
    const folder = temporary(),
      first = boot(folder);

    const run = await until(first, "waiting");
    expect(() => openStore(folder, [])).toThrow(/already using/);
    expect(run.checkpoints?.[0]?.after?.tree).toBeTruthy();
    expect(run.diff).toContain("+  if (list.some");
    expect(git(first.store.state().projects[0].path, "status", "--short")).toBe(
      "",
    );
    first.close();
    const second = boot(folder);
    expect(second.store.get(run.id)).toEqual(run);

    const answer = Action.cases.Answer.make({
      approve: true,
      id: run.id,
      version: run.updated,
      note: "LGTM",
    });

    second.act(answer);
    expect(() => second.act(answer)).toThrow(/no longer pending/);
    const finished = await until(second, "completed");
    expect(finished.checkpoints).toHaveLength(1);
    expect(finished.checkpoints?.[0]?.before).toEqual(
      run.checkpoints?.[0]?.before,
    );
    expect(finished.entries.at(-1)?.text).toContain("All 3 tests passed");
    expect(
      finished.entries.filter((e) => e.kind === "result").map((e) => e.stage),
    ).toEqual(["reproduce", "fix", "review", "verify"]);
  });
  it("invalidates a pending approval when untracked work changes after review", async () => {
    const e = boot(temporary());
    const waiting = await until(e, "waiting");

    const approve = (run: Run) =>
      e.act(
        Action.cases.Answer.make({
          id: run.id,
          version: run.updated,
          note: "Reviewed",
          approve: true,
        }),
      );

    writeFileSync(join(waiting.cwd, "late.txt"), "arrived after review");
    expect(() => approve(waiting)).toThrow(/Worktree changed/);
    const refreshed = e.store.get(waiting.id);
    expect(refreshed.status).toBe("waiting");
    expect(refreshed.diff).toContain("arrived after review");
    expect(refreshed.entries.some((e) => e.kind === "answer")).toBe(false);
    expect(() => approve(waiting)).toThrow(/no longer pending/);
    approve(refreshed);
    expect(
      (await until(e, "completed")).entries.filter((e) => e.kind === "answer"),
    ).toHaveLength(1);
  });

  it("blocks routing and retry if a failing provider leaves a forbidden new file", async () => {
    const dir = temporary();
    let calls = 0;

    const engine = boot(dir, async (run) => {
      calls++;
      writeFileSync(join(run.cwd, "factory", "unexpected.txt"), "denied");
      throw Error("Provider exited");
    });

    await until(engine, "waiting");
    const root = join(dir, "todo-app");
    const policy = realpathSync(join(root, "factory"));
    const file = join(policy, "factory.yaml");
    writeFileSync(
      join(policy, "hooks.yaml"),
      "afterWorker: [{name: Guard, protect: [factory/]}]",
    );
    writeFileSync(
      file,
      readFileSync(file, "utf8") +
        "\nhooks: " +
        JSON.stringify([
          { format: "factory-code", path: policy, strict: true },
        ]),
    );
    const project = inspect("fixture", root, true);

    const id = engine.act(
      Action.cases.Start.make({
        project: project.id,
        revision: project.revision,
        prompt: "Run with policy",
        provider: "factory",
        model: "",
        from: "",
      }),
    );

    const failed = await until(engine, "failed", id);
    expect(calls).toBe(1);
    expect(
      failed.entries.find((e) => e.hookStatus === "denied")?.text,
    ).toContain("factory/unexpected.txt");
    expect(
      failed.entries.some((e) => e.kind === "result" || e.kind === "gate"),
    ).toBe(false);
    expect(retryTarget(failed)).toBeUndefined();
  });

  it("resumes a failed foreman decision after restart without repeating the approved worker", async () => {
    const dir = temporary();

    const first = boot(dir, async (_, worker) =>
      worker.role === "foreman" ? "invalid" : "Ready",
    );

    await until(first, "waiting");
    const file = join(dir, "todo-app", "factory", "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "to: verify",
        "to: [{stage: verify, when: approved}, {stage: end, when: blocked}]",
      ),
    );
    const p = inspect("fixture", join(dir, "todo-app"), true);

    const id = first.act(
      Action.cases.Start.make({
        project: p.id,
        revision: p.revision,
        prompt: "Route after review",
        provider: "factory",
        model: "",
        from: "",
      }),
    );

    const gate = await until(first, "waiting", id);
    first.act(
      Action.cases.Answer.make({
        id,
        version: gate.updated,
        approve: true,
        note: "Run verification",
      }),
    );
    const failed = await until(first, "failed", id);
    expect(retryTarget(failed)?.kind).toBe("route");
    const progress = factoryProgress(failed.factory, failed);
    expect(progress.routing).toBe(true);
    expect(
      progress.status(failed.factory.steps.find((s) => s.id === "review")!),
    ).toBe("completed");
    first.close();
    const calls: string[] = [];

    const second = boot(dir, async (run, worker) => {
      calls.push(worker.id);
      expect(
        run.entries.filter((e) => e.kind === "answer").map((e) => e.text),
      ).toEqual(["Approved · Run verification"]);

      return worker.role === "foreman" ? "[2,1]" : "Verified";
    });

    const retry = Action.cases.RetryFactory.make({
      id,
      version: failed.updated,
    });

    expect(() => second.act({ ...retry, version: failed.updated - 1 })).toThrow(
      /no longer/,
    );
    second.act(retry);
    expect(() => second.act(retry)).toThrow(/no longer/);
    const done = await until(second, "completed", id);
    expect(calls).toEqual(["foreman", "qa"]);
    expect(done.checkpoints).toHaveLength(1);
    expect(
      done.entries.filter((e) => e.kind === "result").map((e) => e.stage),
    ).toEqual(["reproduce", "fix", "review", "verify"]);
    expect(retryTarget(done)).toBeUndefined();
  });

  it("scopes progress to the current request and the current visit through a loop", async () => {
    const e = boot(temporary());
    const r = await until(e, "waiting");
    const stage = r.factory.steps.find((s) => s.id === r.stage)!;

    const running = r.entries.find(
      (entry) => entry.kind === "running" && entry.stage === stage.id,
    )!;

    const original = {
      playbook: "feature",
      size: "small",
      stages: ["intake", "build"],
    };

    const expanded = {
      ...original,
      size: "standard",
      stages: ["intake", "plan", "build"],
    };

    const again: Run = {
      ...r,
      status: "running",
      entries: [
        ...r.entries,
        { ...running, kind: "log", factoryPlan: original },
        { ...running, kind: "log", factoryPlan: expanded },
        running,
      ],
    };

    const progress = factoryProgress(r.factory, again);
    expect(progress.plan).toEqual(expanded);
    expect(progress.status(stage)).toBe("running");
    expect(progress.visits.get(stage.id)?.at(-1)?.gate).toBeUndefined();
    const request = r.entries.find((e) => e.kind === "request")!;

    const later = factoryProgress(r.factory, {
      ...again,
      entries: [...again.entries, request, running],
    });

    expect(later.plan).toBeUndefined();
    expect(later.completed).toBe(0);
    expect(later.visits.size).toBe(1);
    expect(later.decisions).toEqual([]);
    expect(
      retryTarget({ ...again, status: "interrupted", provider: "codex" })?.kind,
    ).toBe("worker");
    expect(
      retryTarget({ ...again, status: "cancelled", provider: "codex" }),
    ).toBeUndefined();
  });

  it("honors rejection and isolates each run", async () => {
    const e = boot(temporary());
    const r = await until(e, "waiting");
    e.act(
      Action.cases.Answer.make({
        id: r.id,
        version: r.updated,
        approve: false,
        note: "Stop",
      }),
    );
    expect(e.store.get(r.id).status).toBe("cancelled");

    const id = e.act(
      Action.cases.Start.make({
        project: "fixture",
        revision: e.store.state().projects[0].revision,
        prompt: promptExample,
        provider: "example",
        model: "",
        from: "",
      }),
    );

    const other = await until(e, "waiting", id);
    expect(other.cwd).not.toBe(r.cwd);
    expect(other.diff).toEqual(r.diff);
  });
  it("validates ordered choices, snapshots worker instructions and passes prior results", async () => {
    const dir = temporary(),
      repo = initExample(dir);

    const yaml = join(repo, "factory/factory.yaml");
    const calls: string[] = [];

    const e = boot(dir, async (r, w, instruction) => {
      calls.push(w.id);

      if (w.role === "foreman") {
        expect(instruction.indexOf("when bug")).toBeLessThan(
          instruction.indexOf("when feature"),
        );

        return "[2,1]";
      }

      if (w.id === "reviewer") expect(r.entries.at(-2)?.text).toBe("Fixed it");

      return w.id === "developer" ? "Fixed it" : "OK";
    });

    await until(e, "waiting");
    writeFileSync(
      yaml,
      readFileSync(yaml, "utf8").replace(
        "{ to: reproduce }",
        "{ to: [{ stage: fix, when: bug }, { stage: verify, when: feature }] }",
      ),
    );
    const p = inspect("fixture", repo, true);

    const id = e.act(
      Action.cases.Start.make({
        project: p.id,
        revision: p.revision,
        prompt: "Bug",
        provider: "factory",
        model: "",
        from: "",
      }),
    );

    const run = await until(e, "waiting", id);
    writeFileSync(yaml, "broken");
    e.act(
      Action.cases.Answer.make({
        approve: true,
        id,
        version: run.updated,
        note: "",
      }),
    );
    await until(e, "completed", id);
    expect(calls).toEqual(["foreman", "developer", "reviewer", "qa"]);
    expect(run.entries.find((e) => e.kind === "route")?.decision).toEqual({
      index: 0,
      to: "fix",
      when: "bug",
    });
  });
  it("records the exact rule through rework and stops safely on missing or invalid matches", async () => {
    const dir = temporary(),
      repo = initExample(dir);

    const decisions = ["[2]", "[3,1]", "[3]", "[]", "[4]", "fix"];

    const e = boot(dir, async (_, worker) =>
      worker.role === "foreman" ? decisions.shift()! : "OK",
    );

    await until(e, "waiting");
    const file = join(repo, "factory/factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "to: fix",
        "to: [{stage: reproduce, when: rework}, {stage: reproduce, when: retry}, {stage: end, when: blocked}]",
      ),
    );
    const p = inspect("fixture", repo, true);

    const start = () =>
      e.act(
        Action.cases.Start.make({
          project: p.id,
          revision: p.revision,
          prompt: "Route me",
          provider: "factory",
          model: "",
          from: "",
        }),
      );

    const finished = await until(e, "completed", start());
    expect(
      finished.entries.flatMap((e) => (e.decision ? [e.decision.when] : [])),
    ).toEqual(["retry", "rework", "blocked"]);

    for (const message of [
      "No route matched",
      "Invalid route selection",
      "Invalid route selection",
    ]) {
      const failed = await until(e, "failed", start());
      expect(failed.entries.at(-1)?.text).toContain(message);
      expect(failed.entries.some((e) => e.decision)).toBe(false);
    }
  });
  it("cancels the worker and never advances to the next stage", async () => {
    let stopped = false;

    const e = boot(
      temporary(),
      (_run, _worker, _prompt, signal) =>
        new Promise((_, fail) =>
          signal.addEventListener("abort", () => {
            stopped = true;
            fail(Error("aborted"));
          }),
        ),
    );

    await until(e, "waiting");

    const id = e.act(
      Action.cases.Start.make({
        project: "fixture",
        revision: e.store.state().projects[0].revision,
        prompt: "task",
        provider: "factory",
        model: "",
        from: "",
      }),
    );

    await expect.poll(() => e.store.get(id).stage).toBe("reproduce");
    e.act(Action.cases.Stop.make({ id }));
    await expect.poll(() => stopped).toBe(true);
    expect(e.store.get(id).status).toBe("cancelled");
    expect(e.store.get(id).checkpoints?.at(-1)?.after?.tree).toBeTruthy();
  });
});

describe("OFS reader", () => {
  function fixture() {
    const dir = temporary();
    cpSync(join(import.meta.dirname, "fixtures/example"), dir, { recursive: true });

    const file = join(dir, "factory/factory.yaml"),
      source = readFileSync(file, "utf8");

    return { dir, file, source };
  }

  it("rejects malformed, ambiguous and unreachable graphs", () => {
    const { dir, file, source } = fixture();

    for (const yaml of [
      source + "\nname: duplicate\n",
      source.replace("to: fix", "to: nonexistent"),
      source.replace("to: end", "to: fix"),
      source.replace("stages/fix.md", "../../private"),
    ]) {
      writeFileSync(file, yaml);
      expect(() => readFactory(dir)).toThrow();
    }
  });
  it("discovers GitHub factory folders and permits disconnected stages but not start to end", () => {
    const { dir, source } = fixture();
    mkdirSync(join(dir, ".github"));
    renameSync(join(dir, "factory"), join(dir, ".github", "factory"));
    expect(readFactory(dir)?.path).toBe(".github/factory/factory.yaml");
    expect(
      readFactory(dir, source.replace("to: reproduce", "to: verify"))?.steps,
    ).toHaveLength(4);
    expect(() =>
      readFactory(dir, source.replace("to: reproduce", "to: end")),
    ).toThrow(/Cannot start at end/);
    writeFileSync(join(dir, "factory.yaml"), source);
    expect(() => readFactory(dir)).toThrow(/Multiple factory roots/);
  });
  it("never follows stage prompt symlinks", () => {
    const { dir } = fixture(),
      path = join(dir, "factory/stages/fix.md");

    rmSync(path);
    symlinkSync("/etc/hosts", path);
    expect(() => readFactory(dir)).toThrow(/symlink/);
  });
  it("scopes skill overrides and allows inspection outside Git", () => {
    const { dir } = fixture();

    for (const [suffix, body] of [
      ["skills", "shared guide"],
      ["workers/developer/skills", "override guide"],
    ]) {
      const folder = join(dir, "factory", suffix, "checks");
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        join(folder, "SKILL.md"),
        "---\nname: checks\ndescription: Check changes\n---\n" + body,
      );
    }

    const p = inspect("preview", dir);
    expect(p.problem).toMatch(/Preview only/);
    const developer = p.factory?.workers.find((w) => w.id === "developer");
    expect(developer?.body).toContain("override guide");
    expect(developer?.body).not.toContain("shared guide");
    expect(p.factory?.workers.find((w) => w.id === "reviewer")?.body).toContain(
      "shared guide",
    );
  });
  it("blocks execution when a policy is unsupported", () => {
    const { dir, file, source } = fixture();
    writeFileSync(file, source + "\nnetworkPolicy: {}\n");
    expect(readFactory(dir)?.warning).toContain("Cannot enforce");
  });
});

describe("global defaults", () => {
  it("resolves both modes, preserves project files and pins approvals and follow-ups across restarts", async () => {
    const home = temporary();
    const seen: string[] = [];

    const agent: Agent = async (run) => {
      seen.push(run.instructions ?? "");

      return "OK";
    };

    const e = boot(home, agent);
    await until(e, "waiting");
    const example = e.store.state().projects[0];
    const file = join(example.path, example.factory!.path);
    const original = readFileSync(file, "utf8");
    const repo = initExample(temporary());
    rmSync(join(repo, "factory"), { recursive: true });
    const id = e.act(Action.cases.Add.make({ path: repo }));
    e.act(
      Action.cases.CreateGlobal.make({
        revision: e.store.state().defaults.revision,
      }),
    );
    expect(() =>
      e.act(
        Action.cases.CreateGlobal.make({
          revision: e.store.state().defaults.revision,
        }),
      ),
    ).toThrow(/already exists/);

    const save = (mode: "off" | "fallback" | "all", enabled = true) =>
      e.act(
        Action.cases.SaveDefaults.make({
          revision: e.store.state().defaults.revision,
          mode,
          enabled,
          text: "Shared conventions",
        }),
      );

    writeFileSync(join(example.path, "CLAUDE.md"), "Local exception");
    save("fallback");
    expect(e.store.state().projects.map((p) => p.inherited)).toEqual([
      false,
      true,
    ]);
    expect(e.store.state().projects[1].id).toBe(id);
    save("all");
    const p = e.store.state().projects[0];
    expect(p.inherited).toBe(true);

    const start = Action.cases.Start.make({
      provider: "factory",
      project: p.id,
      model: "",
      prompt: "Create a plan",
      revision: p.revision,
      from: "",
    });

    const runId = e.act(start);
    const waiting = await until(e, "waiting", runId);
    expect(waiting.instructions).toMatch(
      /Shared conventions[\s\S]+Local exception/,
    );
    expect(waiting.inherited).toBe(true);
    e.close();
    const next = boot(home, agent);
    const d = next.store.state().defaults;
    expect(d.mode).toBe("all");
    expect(d.enabled).toBe(true);
    expect(next.store.state().projects.every((p) => p.inherited)).toBe(true);
    next.act(
      Action.cases.FactoryEdit.make({
        id: "global",
        revision: d.factoryRevision,
        source: d.factory!.source.replace("Shared workflow", "New workflow"),
        save: true,
      }),
    );
    expect(next.store.state().projects[0].factory?.name).toBe("New workflow");
    expect(readFileSync(file, "utf8")).toBe(original);
    next.act(
      Action.cases.SaveDefaults.make({
        mode: "off",
        enabled: false,
        text: "Updated",
        revision: next.store.state().defaults.revision,
      }),
    );
    expect(next.store.state().projects[0].factory?.name).toBe(
      example.factory?.name,
    );
    expect(next.store.state().projects[1].factory).toBeNull();
    next.act(
      Action.cases.Answer.make({
        id: runId,
        version: waiting.updated,
        note: "",
        approve: true,
      }),
    );
    const done = await until(next, "completed", runId);
    expect(done.factory.name).toBe("Shared workflow");
    next.act({ ...start, from: runId });
    await until(next, "waiting", runId);
    expect(seen).toEqual(Array(4).fill(waiting.instructions));
  });
  it("checks external edits and rejects symlinks before exposing or overwriting instructions", async () => {
    const home = temporary(),
      e = boot(home);

    await until(e, "waiting");
    const d = e.store.state().defaults;

    const save = Action.cases.SaveDefaults.make({
      mode: "off",
      enabled: true,
      text: "global",
      revision: d.revision,
    });

    e.act(save);
    const project = e.store.state().projects[0];
    const path = join(d.root, "CLAUDE.md");
    const revision = e.store.state().defaults.revision;
    writeFileSync(path, "external");
    expect(() => e.act({ ...save, revision })).toThrow(/Defaults changed/);
    expect(readFileSync(path, "utf8")).toBe("external");
    expect(() =>
      e.act(
        Action.cases.Start.make({
          provider: "factory",
          project: project.id,
          revision: project.revision,
          prompt: "task",
          model: "",
          from: "",
        }),
      ),
    ).toThrow(/Project changed/);
    symlinkSync(path, join(project.path, "CLAUDE.md"));
    e.act(Action.cases.Refresh.make({ id: project.id }));
    expect(e.store.state().projects[0].problem).toContain("regular file");
    rmSync(path);
    symlinkSync(join(project.path, project.factory!.path), path);
    e.act(Action.cases.ReloadDefaults.make({}));
    expect(e.store.state().defaults.textProblem).toContain("regular file");
    expect(e.store.state().defaults.text).toBe("");
  });
});

describe("Studio creation and scope", () => {
  it("only installs a starter after save, refuses stale creation and protects unrelated files", async () => {
    const home = temporary();
    const e = boot(home);
    await until(e, "waiting");
    const repo = initExample(temporary());
    rmSync(join(repo, "factory"), { recursive: true });
    const id = e.act(Action.cases.Add.make({ path: repo }));
    const source = e.store.state().starter!.source;

    const draft = Action.cases.FactoryEdit.make({
      id,
      revision: "new",
      source,
      save: false,
    });

    expect(() =>
      e.act({
        ...draft,
        source: source.replace("to: implement", "to: missing"),
      }),
    ).toThrow(/Unknown stage/);
    e.act(draft);
    expect(readFactory(repo)).toBeNull();
    mkdirSync(join(repo, "factory"));
    const note = join(repo, "factory/note.md");
    writeFileSync(note, "unchanged");
    expect(() => e.act({ ...draft, save: true })).toThrow(/already exists/);
    expect(readFileSync(note, "utf8")).toBe("unchanged");
    rmSync(join(repo, "factory"), { recursive: true });
    e.act({ ...draft, save: true });
    expect(readFactory(repo)?.workers.map((w) => w.id)).toContain("developer");
    expect(() => e.act({ ...draft, save: true })).toThrow(/changed on disk/);
    expect(e.store.state().defaults.factory).toBeNull();
  });
  it("keeps a global proposal inactive until enabled and checks revisions on save", async () => {
    const home = temporary();
    const e = boot(home);
    await until(e, "waiting");
    const local = e.store.state().projects[0].factory;
    const source = e.store.state().starter!.source;

    const draft = Action.cases.FactoryEdit.make({
      id: "global",
      revision: "new",
      source,
      save: true,
    });

    e.act(draft);
    const d = e.store.state().defaults;
    expect(d.mode).toBe("off");
    expect(e.store.state().projects[0].factory).toEqual(local);

    const update = {
      ...draft,
      revision: d.factoryRevision,
      source: source.replace("Shared workflow", "Reviewed"),
    };

    e.act({ ...update, save: false });
    const file = join(d.root, d.factory!.path);
    writeFileSync(file, source + "\n# External change\n");
    expect(() => e.act(update)).toThrow(/changed on disk/);
    expect(readFileSync(file, "utf8")).toContain("External change");
  });
});

it("returns the original accepted run on retry, including after a restart", async () => {
  const home = temporary();
  const first = boot(home);
  await until(first, "waiting");
  const project = first.store.state().projects[0];

  const request = Action.cases.Start.make({
    submissionId: crypto.randomUUID(),
    project: project.id,
    revision: project.revision,
    provider: "example",
    prompt: promptExample,
    from: "",
    model: "",
  });

  const id = first.act(request);
  expect(first.act(request)).toBe(id);
  await until(first, "waiting", id);
  first.close();
  const second = boot(home);
  expect(second.act(request)).toBe(id);
  expect(() => second.act({ ...request, prompt: "different" })).toThrow(
    /submission ID/,
  );
  expect(second.store.state().runs).toHaveLength(2);
  const other = second.act({ ...request, submissionId: crypto.randomUUID() });
  expect(other).not.toBe(id);
  await until(second, "waiting", other);
});

it("persists thread settings and snooze across restart without invalidating approval", async () => {
  const home = temporary();
  const first = boot(home);
  const gate = await until(first, "waiting");
  const id = gate.id;

  const settings = {
    ...first.store.state().threadSettings,
    days: 14,
    keepPulls: true,
    presets: ["2 hours"],
  };

  const save = Action.cases.ThreadSettings.make({ settings });
  first.act(save);
  expect(() => first.act(save)).toThrow(/changed/);
  first.act(Action.cases.AutoSettle.make({ id, never: true }));
  expect(first.store.get(id).updated).toBe(gate.updated);
  first.act(
    Action.cases.Answer.make({
      id,
      version: gate.updated,
      approve: true,
      note: "",
    }),
  );
  const finished = await until(first, "completed");
  first.act(
    Action.cases.Snooze.make({
      id,
      after: finished.entries.length,
      until: null,
    }),
  );
  first.close();
  const second = boot(home);
  expect(second.store.state().threadSettings).toEqual({
    ...settings,
    revision: 1,
  });
  expect(second.store.get(id)).toMatchObject({
    updated: finished.updated,
    triage: { never: true, snooze: { until: null } },
  });
  second.act(
    Action.cases.Snooze.make({ id, after: finished.entries.length, until: 0 }),
  );
  expect(second.store.get(id).triage?.snooze).toBeNull();
});

it("keeps pinned groups and approval versions over restarts", async () => {
  const root = temporary();
  const engine = boot(root);
  const run = await until(engine, "waiting");
  const organization = { pinned: true, settled: false, group: "Group" };
  engine.act(Action.cases.Organize.make({ id: run.id, organization }));
  expect(() =>
    engine.act(
      Action.cases.Organize.make({
        id: run.id,
        organization: { ...organization, pinned: false, settled: true },
      }),
    ),
  ).toThrow(/Finish/);
  engine.close();
  const next = boot(root);
  expect(next.store.get(run.id)).toMatchObject({
    organization,
    updated: run.updated,
  });
  next.act(
    Action.cases.Answer.make({
      id: run.id,
      version: run.updated,
      note: "",
      approve: true,
    }),
  );
  expect((await until(next, "completed")).organization).toEqual(organization);
});

it("compacts an idle thread once and skips open terminals", async () => {
  const engine = boot(temporary(), async (...args) =>
    args[8]?.summarizing ? "Short summary" : "A complete answer. ".repeat(120),
  );

  const project = engine.store.state().projects[0];

  const id = engine.act(
    Action.cases.Start.make({
      project: project.id,
      revision: project.revision,
      from: "",
      provider: "codex",
      model: "",
      direct: true,
      prompt: "Explain this code",
    }),
  );

  const completed = await until(engine, "completed", id);
  engine.store.setDaily({ ...engine.store.state().daily!, compactMinutes: 1 });
  engine.daily.tick(() => true, completed.updated + 90000);
  expect(engine.store.get(id).entries.some((row) => row.compactRequest)).toBe(
    false,
  );
  engine.daily.tick(() => false, completed.updated + 90000);
  const summarized = await until(engine, "completed", id);
  expect(summarized.entries.some((row) => row.compaction)).toBe(true);
  engine.daily.tick(() => false, summarized.updated + 90000);
  expect(
    engine.store.get(id).entries.filter((row) => row.compactRequest),
  ).toHaveLength(1);
});

it("schedules durable runs once, skips missed intervals and protects edited worktrees", async () => {
  const home = temporary();
  const engine = boot(home, async () => "Scheduled result");
  const project = engine.store.state().projects[0];

  const change = (change: DailyChange) =>
    engine.handle(
      Action.cases.Daily.make({
        change,
        revision: engine.store.state().daily!.revision,
      }),
    );

  git(project.path, "branch", "daily-base");
  await change(
    DailyChange.cases.Workspace.make({
      project: project.id,
      options: {
        ...workspaceDefaults,
        layout: "project",
        branch: "daily-base",
        sparse: "src",
      },
    }),
  );
  const now = Date.now() + 60000;
  await change(
    DailyChange.cases.Schedule.make({
      id: "",
      project: project.id,
      name: "review",
      prompt: "Review these files",
      model: "",
      provider: "codex",
      minutes: 60,
      next: now,
    }),
  );
  const tick = () => engine.daily.tick(() => false, now + 3 * 3600000);
  tick();
  tick();
  const job = engine.store.state().daily!.jobs[0];
  expect(job.history).toHaveLength(1);
  expect(job.history[0].error).toBe("");
  expect(job.next).toBe(now + 4 * 3600000);
  const run = await until(engine, "completed", job.history[0].run);
  expect(run.cwd).toContain("/worktrees/" + project.id + "/");
  expect(git(run.cwd, "sparse-checkout", "list").trim()).toBe("src");
  expect(readFileSync(join(run.cwd, "src/todos.mjs"), "utf8")).toContain(
    "addTodo",
  );
  engine.store.save({ ...run, archived: true });

  const clean = () =>
    change(DailyChange.cases.Clean.make({ id: run.id, version: run.updated }));

  writeFileSync(join(run.cwd, "unsaved"), "keep");
  await expect(clean()).rejects.toThrow(/clean/);
  rmSync(join(run.cwd, "unsaved"));
  await clean();
  expect(engine.store.get(run.id).missing).toBe(true);
  engine.close();
  const reopened = boot(home);
  reopened.daily.tick(() => false, now + 3 * 3600000);
  expect(reopened.store.state().daily?.jobs[0].history).toHaveLength(1);
});

it("refuses dirty and diverging pulls without overwriting local work", async () => {
  const home = temporary();
  const engine = boot(home);
  const run = await until(engine, "waiting");
  const files = localAdapters(home, new Map()).files;
  const repo = join(home, "remote.git");
  git(home, "init", "--bare", repo);
  files.connectOrigin(run.cwd, repo);
  const review = () => files.review(run, GitRequest.cases.Status.make({}));
  const target = "topic";
  const pull = () => files.fastForward(run.cwd, target, review().revision);
  writeFileSync(join(run.cwd, "local.txt"), "keep");
  await expect(pull()).rejects.toThrow(/clean/);
  git(run.cwd, "add", "-A");
  git(run.cwd, "commit", "-m", "Local work");
  const sha = git(run.cwd, "rev-parse", "HEAD").trim();
  const other = join(home, "other");
  git(home, "clone", run.cwd, other);
  git(other, "reset", "--hard", "HEAD~1");
  writeFileSync(join(other, "other.txt"), "other");
  git(other, "add", "other.txt");
  git(
    other,
    "-c",
    "user.name=Tester",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-m",
    "Other work",
  );
  git(other, "push", repo, "HEAD:refs/heads/" + target);
  await expect(pull()).rejects.toThrow(/fast-forward/);
  expect(git(run.cwd, "rev-parse", "HEAD").trim()).toBe(sha);
  expect(readFileSync(join(run.cwd, "local.txt"), "utf8")).toBe("keep");
});

it("creates only the reviewed GitHub repository and checks visibility before pushing", async () => {
  const home = temporary();
  const engine = boot(home);
  const run = await until(engine, "waiting");
  const files = localAdapters(home, new Map()).files;
  const current: Run = { ...run, status: "completed" };
  const state = files.review(current, GitRequest.cases.Status.make({}));

  const action = Action.cases.Publish.make({
    id: run.id,
    revision: state.revision,
    publication: Publication.cases.CreateOrigin.make({
      repo: "team/test",
      private: true,
    }),
  });

  const calls: string[] = [];

  const port = {
    ...files,
    push: async (cwd: string, sha: string, branch: string) => {
      calls.push(
        git(cwd, "remote", "get-url", "origin").trim() +
          " " +
          branch +
          " " +
          sha,
      );
    },
  };

  await expect(
    publish(current, action, port, async (path) =>
      path === "user"
        ? { login: "me" }
        : { full_name: "team/test", private: false },
    ),
  ).rejects.toThrow(/changed/);
  expect(git(run.cwd, "remote")).toBe("");
  await publish(current, action, port, async (path, body) => {
    if (path === "user") return { login: "me" };
    expect(path).toBe("orgs/team/repos");
    expect(body).toEqual({ name: "test", private: true });

    return { full_name: "team/test", private: true };
  });
  expect(calls).toEqual([
    "https://github.com/team/test.git " +
      current.branch +
      " " +
      state.history[0].sha,
  ]);
  await expect(
    publish(current, action, port, async () => null),
  ).rejects.toThrow(/Refresh/);
});

it("discovers an agent child and rejects unrelated processes and stale stop requests", async () => {
  const engine = boot(temporary());
  const run = await until(engine, "waiting");
  const shells = terminals(engine.store);

  const worker =
    'require("http").createServer((_,res)=>res.end("ok")).listen(0,"127.0.0.1",function(){console.log(this.address().port)})';

  const launch = () =>
    spawn(process.execPath, ["-e", worker], {
      cwd: run.cwd,
      stdio: ["ignore", "pipe", "inherit"],
    });

  const agent = spawn(
    process.execPath,
    [
      "-e",
      'const child = require("node:child_process").spawn(process.execPath,["-e",process.argv[1]],{stdio:"inherit"}); process.on("SIGTERM",()=>child.kill());',
      worker,
    ],
    { cwd: run.cwd, stdio: ["ignore", "pipe", "inherit"] },
  );

  const other = launch();

  try {
    trackAgent(run.cwd, agent);

    const [[data]] = await Promise.all([
      once(agent.stdout, "data"),
      once(other.stdout, "data"),
    ]);

    const inspect = { id: run.id, slot: null, stop: null };
    const items = await shells.servers(inspect);
    expect(items).toHaveLength(1);
    const [item] = items;
    expect(item.source).toBe("Agent");
    expect(item.port).toBe(Number(data));
    await expect(
      shells.servers({ ...inspect, stop: { ...item, identity: "stale" } }),
    ).rejects.toThrow(/Server changed/);
    expect(await (await fetch(item.url)).text()).toBe("ok");
    await expect(shells.servers({ ...inspect, stop: item })).resolves.toEqual(
      [],
    );
    expect(other.exitCode).toBeNull();
  } finally {
    other.kill();
    agent.kill();
    shells.close();
  }
});

it("switches clean shared worktrees together and refuses occupied, stale and invalid branch targets", async () => {
  const engine = boot(temporary());
  const run = await until(engine, "waiting");
  const { id, cwd } = run;

  const invoke = (request: GitRequest) =>
    engine.handle(Action.cases.Git.make({ id, request }));

  const status = async () => {
    const result = await invoke(GitRequest.cases.Branches.make({}));

    if (!("git" in result)) throw Error("Missing Git state");

    return result.git;
  };

  const change = (
    revision: string,
    name: string,
    target: string | null = null,
  ) => invoke(GitRequest.cases.SwitchBranch.make({ name, revision, target }));

  await expect(change((await status()).revision, "topic")).rejects.toThrow(
    /Finish/,
  );
  engine.act(
    Action.cases.Answer.make({
      id,
      version: run.updated,
      note: "",
      approve: false,
    }),
  );
  const peer = { ...engine.store.get(id), id: crypto.randomUUID() };
  engine.store.save(peer);
  const dirty = await status();
  await expect(change(dirty.revision, "topic")).rejects.toThrow(/stash/);
  git(cwd, "restore", "--worktree", ".");
  const clean = await status();
  const original = clean.branches?.find((b) => b.name === run.branch);
  const main = clean.branches?.find((b) => b.name === "main");
  expect(main?.occupied).toBe(true);
  await expect(change(clean.revision, "main", main!.sha)).rejects.toThrow(
    /already checked out/,
  );
  await expect(change(clean.revision, "--detach")).rejects.toThrow(
    /valid local/,
  );
  await expect(change(clean.revision, "bad..branch")).rejects.toThrow(
    /valid local/,
  );
  await change(clean.revision, "topic/test");
  expect(engine.store.get(peer.id).branch).toBe("topic/test");
  expect(git(cwd, "branch", "--show-current").trim()).toBe("topic/test");
  await expect(change(clean.revision, "stale")).rejects.toThrow(
    /Git state changed/,
  );
  const latest = await status();
  await expect(change(latest.revision, run.branch, "stale")).rejects.toThrow(
    /list changed/,
  );
  await change(latest.revision, run.branch, original!.sha);
  expect(engine.store.get(id).branch).toBe(run.branch);
  expect(engine.store.get(peer.id).branch).toBe(run.branch);
});

it("protects the approval gate, handles literal Git paths, and rejects stale reviews", async () => {
  const engine = boot(temporary());
  const run = await until(engine, "waiting");
  const id = run.id;

  const invoke = (request: GitRequest) =>
    engine.handle(Action.cases.Git.make({ id, request }));

  const status = async () => {
    const result = await invoke(GitRequest.cases.Status.make({}));

    if (!("git" in result)) throw Error("Missing Git state");

    return result.git;
  };

  const path = ":(glob)*";
  writeFileSync(join(run.cwd, path), "staged content");
  const { revision } = await status();
  const stage = GitRequest.cases.Stage.make({ path, revision });
  await expect(invoke(stage)).rejects.toThrow(/Finish/);
  engine.act(
    Action.cases.Answer.make({
      id,
      version: run.updated,
      note: "",
      approve: false,
    }),
  );
  await invoke(stage);
  expect(git(run.cwd, "diff", "--cached", "--name-only").trim()).toBe(path);
  const staged = await status();
  writeFileSync(join(run.cwd, path), "newer content");
  git(run.cwd, "--literal-pathspecs", "add", "--", path);
  await expect(
    invoke(
      GitRequest.cases.Commit.make({
        message: "Stale review",
        revision: staged.revision,
      }),
    ),
  ).rejects.toThrow(/Git state changed/);
  await expect(
    invoke(GitRequest.cases.InspectCommit.make({ sha: "--all" })),
  ).rejects.toThrow(/recent commit/);
  expect(git(run.cwd, "rev-parse", "HEAD").trim()).toBe(run.base);
  expect(engine.store.get(id).diff).toBe(run.diff);
});

describe("thread follow-ups", () => {
  const changes = QueueChange.cases;

  const add = (prompt: string) =>
    changes.Add.make({ prompt, provider: "codex", model: "queued-model" });

  function queue(
    engine: ReturnType<typeof boot>,
    id: string,
    change: typeof QueueChange.Type,
  ) {
    return Action.cases.Queue.make({
      id,
      revision: engine.store.get(id).queue?.revision ?? 0,
      change,
    });
  }

  async function start(engine: ReturnType<typeof boot>, direct = true) {
    const original = await until(engine, "waiting");
    expect(() => engine.act(queue(engine, original.id, add("no")))).toThrow(
      /local agent/,
    );
    const p = engine.store.state().projects[0];

    return engine.act(
      Action.cases.Start.make({
        project: p.id,
        revision: p.revision,
        from: "",
        direct,
        prompt: "First",
        provider: "codex",
        model: "",
      }),
    );
  }

  it("runs a queued objective in order and rejects stale goal actions after a replacement", async () => {
    const first = Promise.withResolvers<string>();
    const home = temporary();
    const seen: string[] = [];

    const engine = boot(
      home,
      async (run, _worker, _instruction, _signal, progress) => {
        if (!run.goal) return first.promise;
        seen.push(run.goal.objective);
        progress("", undefined, undefined, undefined, {
          goal: {
            status: "complete",
            checks: 2,
            lastCheck: "",
            tokens: 125,
            seconds: 4,
          },
        });

        return "Done";
      },
    );

    const id = await start(engine);
    engine.act(queue(engine, id, add("/goal Verify all routes")));
    expect(() => engine.act(queue(engine, id, add("/goal resume")))).toThrow(
      /controls/,
    );
    engine.act(queue(engine, id, add("/goal Check docs")));

    const stale = Action.cases.Goal.make(
      goalAction(engine.store.get(id), "/goal clear"),
    );

    first.resolve("Ready");
    const result = await until(engine, "completed", id);
    expect(seen).toEqual(["Verify all routes", "Check docs"]);
    expect(result.goal).toMatchObject({
      status: "complete",
      objective: "Check docs",
      checks: 2,
      tokens: 125,
    });
    expect(() => engine.act(stale)).toThrow(/changed/);
    engine.close();
    const reopened = boot(home);
    expect(reopened.store.get(id).goal).toEqual(result.goal);
    reopened.act(Action.cases.Goal.make(goalAction(result, "/goal clear")));
    expect(reopened.store.get(id).goal).toBeNull();
  });

  it("pauses an interrupted goal on restart and keeps the remaining queue paused", async () => {
    const home = temporary();
    const gate = Promise.withResolvers<string>();
    const engine = boot(home, async () => gate.promise);
    const id = await start(engine);
    engine.act(queue(engine, id, add("After the goal")));
    engine.act(
      Action.cases.Goal.make(
        goalAction(engine.store.get(id), "/goal Keep going"),
      ),
    );
    expect(engine.store.get(id).goal?.status).toBe("active");
    engine.close();
    const reopened = boot(home, async () => "No automatic restart");
    const interrupted = reopened.store.get(id);
    expect(interrupted.status).toBe("interrupted");
    expect(interrupted.goal?.status).toBe("paused");
    expect(interrupted.queue?.paused).toBe(true);
    expect(interrupted.queue?.items[0].prompt).toBe("After the goal");
    gate.resolve("too late");
  });

  it("does not interrupt other work when clearing a paused goal", async () => {
    const gate = Promise.withResolvers<string>();
    const engine = boot(temporary(), async () => gate.promise);
    const id = await start(engine);

    const apply = (text: string) =>
      engine.act(
        Action.cases.Goal.make(goalAction(engine.store.get(id), text)),
      );

    apply("/goal First objective");
    engine.act(Action.cases.Stop.make({ id }));
    expect(engine.store.get(id).goal?.status).toBe("paused");
    const prior = engine.store.get(id);
    engine.act(
      Action.cases.Start.make({
        project: prior.project,
        revision: "",
        direct: true,
        provider: "codex",
        model: "",
        prompt: "Independent",
        from: id,
      }),
    );

    const queuedResume = QueueChange.cases.Add.make({
      prompt: "/goal resume",
      resumeToken: prior.goal!.token,
      provider: "codex",
      model: "",
    });

    engine.act(queue(engine, id, queuedResume));
    expect(() => engine.act(queue(engine, id, queuedResume))).toThrow(
      /already queued/,
    );
    apply("/goal clear");
    expect(engine.store.get(id).status).toBe("running");
    gate.resolve("Unrelated result");
    const run = await until(engine, "completed", id);
    expect(
      run.entries.filter((e) => e.text === "Unrelated result"),
    ).toHaveLength(1);
    expect(run.goal).toBeNull();
    expect(run.entries.at(-1)?.text).toContain("Skipped a queued resume");
    expect(run.queue?.items).toHaveLength(0);
  });
  it.each([true, false])(
    "starts a new session at a queued /clear, including with another message %s",
    async (another) => {
      const home = temporary();
      const gate = Promise.withResolvers<string>();
      const prompts: string[] = [];

      const engine = boot(home, async (run) => {
        prompts.push(handoff(run, []).context);

        if (prompts.length === 1) return gate.promise;

        return "new answer";
      });

      const id = await start(engine);
      engine.act(queue(engine, id, add("/clear")));

      if (another) engine.act(queue(engine, id, add("second request")));
      gate.resolve("old answer");
      const finished = await until(engine, "completed", id);
      expect(finished.entries.some((e) => e.text === "old answer")).toBe(true);
      expect(finished.entries.filter((e) => e.newSession)).toHaveLength(1);
      expect(finished.checkpoints).toHaveLength(another ? 2 : 1);
      expect(finished.queue?.items).toEqual([]);
      expect(prompts).toHaveLength(another ? 2 : 1);

      if (another) {
        expect(prompts[1]).toContain("second request");
        expect(prompts[1]).not.toMatch(/First|old answer|clear/);
      }

      engine.close();
      const after = boot(home).store.get(id);
      expect(after.entries).toEqual(finished.entries);
    },
  );

  it("compacts queued history exactly once between requests and recovers after restart", async () => {
    const home = temporary();
    const gate = Promise.withResolvers<string>();
    const calls: string[] = [];

    const engine = boot(
      home,
      async (
        run,
        worker,
        instruction,
        _signal,
        progress,
        _target,
        _paths,
        refs,
        control,
      ) => {
        calls.push(worker.id);

        if (control?.summarizing) {
          expect(instruction).toMatch(/First.*Original reply/s);
          expect(instruction).not.toContain("/compact");
          expect(refs).toEqual([]);
          expect(control.ready).toBeUndefined();
          expect(control.permission).toBeUndefined();
          progress("Usage", undefined, undefined, undefined, {
            usage: {
              models: [
                { model: "small", input: 99, read: 0, write: 0, output: 1 },
              ],
              limits: [],
            },
          });

          return "Summary of findings";
        }

        if (calls.length === 1) return gate.promise;
        const result = handoff(run, []);
        expect(result.context).toMatch(/Summary of findings.*continue/s);
        expect(JSON.stringify(result)).not.toMatch(
          /Original reply|First|compact command/,
        );

        return "continued";
      },
    );

    const id = await start(engine);
    engine.act(queue(engine, id, add("/compact")));
    engine.act(queue(engine, id, add("continue")));
    gate.resolve("Original reply " + "detailed answer ".repeat(6000));
    const done = await until(engine, "completed", id);
    expect(calls).toEqual(["agent", "compact", "agent"]);
    const record = done.entries.find((e) => e.compaction);
    expect(record?.compaction?.clipped).toBe(1);
    expect(record?.compaction?.after).toBeLessThan(record!.compaction!.before);
    expect(done.checkpoints).toHaveLength(2);
    expect(done.usage?.[0]?.request).toBe(
      done.entries.findIndex((e) => e.compactRequest),
    );
    expect(done.queue?.items).toHaveLength(0);
    engine.close();
    const reopened = boot(home);
    const restored = reopened.store.get(id);
    expect(restored.entries).toEqual(done.entries);
    expect(handoff(restored, []).context).not.toContain("Original reply");
  });

  it.each(["stopped", "oversized", "failed"])(
    "keeps context and pauses remaining messages after a %s compaction",
    async (mode) => {
      const home = temporary();
      const gate = Promise.withResolvers<string>();
      const summarize = Promise.withResolvers<string>();
      const started = Promise.withResolvers<void>();
      let original = true;

      const engine = boot(
        home,
        async (
          run,
          _worker,
          _prompt,
          _signal,
          _progress,
          _target,
          _paths,
          _refs,
          control,
        ) => {
          if (control?.summarizing) {
            started.resolve();

            return summarize.promise;
          }

          if (original) {
            original = false;

            return gate.promise;
          }

          return handoff(run, []).context;
        },
      );

      const id = await start(engine);
      engine.act(queue(engine, id, add("/compact")));
      engine.act(queue(engine, id, add("continue")));
      gate.resolve("Original answer");
      await started.promise;

      if (mode === "stopped") {
        engine.act(Action.cases.Stop.make({ id }));
        summarize.resolve("Late answer");
      } else if (mode === "failed") summarize.reject(Error("CLI disconnected"));
      else summarize.resolve("too long ".repeat(4000));

      const failed = await until(
        engine,
        mode === "stopped" ? "cancelled" : "failed",
        id,
      );

      expect(failed.queue?.paused).toBe(true);
      expect(failed.queue?.items.map((i) => i.prompt)).toEqual(["continue"]);
      expect(failed.entries.some((e) => e.compaction)).toBe(false);
      engine.act(queue(engine, id, changes.Resume.make({})));
      const resumed = await until(engine, "completed", id);
      expect(resumed.entries.at(-1)?.text).toMatch(
        /First.*Original answer.*continue/s,
      );
      expect(resumed.entries.at(-1)?.text).not.toMatch(
        /Late answer|too long|\/compact/,
      );
    },
  );

  it("scopes native questions to the worker, refuses forged choices and never sends twice", async () => {
    const home = temporary();
    const gate = Promise.withResolvers<string>();
    const confirm = Promise.withResolvers<void>();
    const ready = Promise.withResolvers<void>();
    const delivered: string[] = [];

    const engine = boot(home, async (...args) => {
      args[8]?.ask?.(
        [
          {
            header: "Branch",
            question: "Which?",
            options: [{ label: "Main", description: "" }],
            multiple: false,
            custom: false,
          },
        ],
        async (replies) => {
          delivered.push(...(replies?.[0].values ?? []));
          await confirm.promise;
        },
      );
      ready.resolve();

      return gate.promise;
    });

    const id = await start(engine);
    await ready.promise;
    const run = engine.store.get(id);
    const key = run.questions![0].key;
    expect(run.attention).toMatchObject({ kind: "question", key, read: false });

    const action = Action.cases.ReplyQuestion.make({
      id,
      key,
      version: run.updated,
      token: "",
      mode: "reply",
      answers: [{ choices: [0], text: "", attachments: [] }],
    });

    for (const choices of [[-1], [1], [0, 0]])
      await expect(
        engine.handle({
          ...action,
          answers: [{ choices, text: "", attachments: [] }],
        }),
      ).rejects.toThrow(/options/);
    await expect(
      engine.handle({
        ...action,
        answers: [{ choices: [], text: "unsolicited", attachments: [] }],
      }),
    ).rejects.toThrow(/options/);
    await expect(engine.handle({ ...action, mode: "start" })).rejects.toThrow(
      /no longer/,
    );
    const sent = engine.handle(action);
    await expect(engine.handle(action)).rejects.toThrow(/resolved/);
    confirm.resolve();
    await sent;
    await expect(engine.handle(action)).rejects.toThrow(/resolved/);
    expect(delivered).toEqual(["Main"]);
    expect(engine.store.get(id).attention?.kind).toBe("idle");
    gate.resolve("done");
    const final = await until(engine, "completed", id);
    expect(final.questions).toEqual([]);
    expect(final.entries.filter((e) => e.kind === "steer")).toHaveLength(1);
  });

  it("keeps async questions through a restart, drops blocking requests and requires an explicit current follow-up", async () => {
    const home = temporary();
    const ready = Promise.withResolvers<void>();

    const first = boot(home, async (...args) => {
      const item = {
        header: "",
        question: "Which style?",
        options: [],
        multiple: false,
        custom: true,
      };

      args[8]?.ask?.([item]);
      args[8]?.ask?.([item], async () => {
        throw Error("expired");
      });
      ready.resolve();

      return new Promise<string>(() => {});
    });

    const id = await start(first);
    await ready.promise;
    const [later, blocking] = first.store.get(id).questions!;
    first.close();
    let starts = 0;

    const engine = boot(home, async () => {
      starts++;

      return "accepted";
    });

    const run = engine.store.get(id);
    expect(run.questions).toEqual([later]);

    const action = Action.cases.ReplyQuestion.make({
      id,
      key: later.key,
      version: run.updated,
      token: "",
      mode: "start",
      answers: [{ choices: [], text: "Detailed", attachments: [] }],
    });

    await expect(
      engine.handle({ ...action, key: blocking.key, mode: "reply" }),
    ).rejects.toThrow(/unavailable/);
    await expect(engine.handle({ ...action, mode: "steer" })).rejects.toThrow(
      /Review/,
    );
    await expect(
      engine.handle({ ...action, version: run.updated - 1 }),
    ).rejects.toThrow(/Review/);
    expect(starts).toBe(0);
    await engine.handle(action);
    await expect(engine.handle(action)).rejects.toThrow(/unavailable/);
    const result = await until(engine, "completed", id);
    expect(starts).toBe(1);
    expect(result.questions).toEqual([]);
    expect(
      result.entries.findLast((e) => e.kind === "request")?.text,
    ).toContain("Which style?\nDetailed");
  });

  it("binds steering to a single worker, locks concurrent queue edits and persists only accepted messages", async () => {
    const home = temporary();
    const gate = Promise.withResolvers<string>();
    const started = Promise.withResolvers<void>();
    const confirmation = Promise.withResolvers<void>();
    const messages: string[] = [];

    const engine = boot(home, async (...args) => {
      args[8]?.ready?.((text) => {
        messages.push(text);

        return confirmation.promise;
      });
      started.resolve();

      return gate.promise;
    });

    const id = await start(engine);
    await started.promise;
    const token = engine.steering.snapshot()![id].token;

    const draft = (prompt: string) =>
      SteeringInput.cases.Draft.make({ provider: "codex", model: "", prompt });

    const action = (input: typeof SteeringInput.Type) =>
      Action.cases.Steer.make({ id, token, revision: 0, input });

    const stale = action(draft("Wrong stage"));
    await expect(engine.handle({ ...stale, token: "other" })).rejects.toThrow(
      /no longer/,
    );
    await expect(engine.handle(action(draft("/compact")))).rejects.toThrow(
      /Queue this/,
    );
    await expect(
      engine.handle(
        action(
          SteeringInput.cases.Draft.make({
            provider: "codex",
            model: "other",
            prompt: "wrong model",
          }),
        ),
      ),
    ).rejects.toThrow(/Queue this/);
    await expect(
      engine.handle(
        action(
          SteeringInput.cases.Draft.make({
            provider: "codex",
            model: "",
            prompt: "new access",
            threadAccess: ["other"],
          }),
        ),
      ),
    ).rejects.toThrow(/Queue this/);
    expect(messages).toEqual([]);
    engine.act(
      queue(
        engine,
        id,
        changes.Add.make({
          prompt: "Update task",
          provider: "codex",
          model: "",
        }),
      ),
    );
    await expect(engine.handle(stale)).rejects.toThrow(/queue changed/);
    const item = engine.store.get(id).queue!.items[0].id;

    const queued = {
      ...action(SteeringInput.cases.Queued.make({ item })),
      revision: 1,
    };

    const request = engine.handle(queued);
    expect(engine.steering.snapshot()![id].busy).toBe(true);
    await expect(engine.handle(queued)).rejects.toThrow(/acknowledge/);
    expect(() =>
      engine.act(queue(engine, id, changes.Remove.make({ item }))),
    ).toThrow(/acknowledge/);
    expect(engine.store.get(id).queue?.items).toHaveLength(1);
    expect(engine.store.get(id).entries.some((e) => e.kind === "steer")).toBe(
      false,
    );
    confirmation.resolve();
    await request;
    expect(engine.store.get(id).queue?.items).toHaveLength(0);
    await expect(engine.handle(queued)).rejects.toThrow(/queue changed/);
    expect(messages).toEqual(["Update task"]);
    gate.resolve("done");
    await until(engine, "completed", id);
    expect(engine.steering.snapshot()).toEqual({});
    engine.close();
    const reopened = boot(home);
    const history = reopened.store.get(id).entries;
    expect(
      history.filter((e) => e.kind === "steer").map((e) => e.text),
    ).toEqual(["Update task"]);
    expect(history.filter((e) => e.kind === "request")).toHaveLength(1);
    await expect(reopened.handle(queued)).rejects.toThrow(/no longer/);
  });

  it("validates the files supplied to the active worker and keeps them through pruning", async () => {
    const home = temporary(),
      storage = uploads(home);

    const gate = Promise.withResolvers<string>(),
      started = Promise.withResolvers<void>();

    const delivered: string[] = [];

    const engine = boot(home, async (...args) => {
      args[8]?.ready?.(async (text, files) => {
        delivered.push(text, ...files.map((f) => f.name));
      });
      started.resolve();

      return gate.promise;
    });

    const id = await start(engine);
    await started.promise;

    async function* data() {
      yield Buffer.from("ok");
    }

    const file = await storage.save(data(), "notes.txt", 2);

    const steer = (name: string) =>
      engine.handle(
        Action.cases.Steer.make({
          id,
          token: engine.steering.snapshot()![id].token,
          revision: 0,
          input: SteeringInput.cases.Draft.make({
            prompt: "",
            provider: "codex",
            model: "",
            attachments: [{ ...file, name }],
          }),
        }),
      );

    await expect(steer("forged")).rejects.toThrow(/details changed/);
    expect(delivered).toEqual([]);
    await steer(file.name);
    expect(delivered).toEqual(["See attached files.", "notes.txt"]);
    expect(engine.store.get(id).entries.at(-1)).toMatchObject({
      kind: "steer",
      attachments: [file],
    });
    storage.prune(engine.store.state().runs, Date.now() + 25 * 3600000);
    expect(storage.read(file.id).file).toEqual(file);
    gate.resolve("done");
    await until(engine, "completed", id);
  });

  it("retains queued and sent files through cleanup and refuses invalid references", async () => {
    const folder = temporary();
    const storage = uploads(folder);
    const gate = Promise.withResolvers<string>();

    const engine = boot(folder, async (run) =>
      run.entries.filter((e) => e.kind === "request").length === 1
        ? gate.promise
        : "Done",
    );

    const id = await start(engine);

    async function* data() {
      yield Buffer.from("ok");
    }

    const file = await storage.save(data(), "notes.txt", 2);

    const send = (name: string) =>
      engine.act(
        queue(
          engine,
          id,
          changes.Add.make({
            prompt: "",
            provider: "codex",
            model: "",
            attachments: [{ ...file, name }],
          }),
        ),
      );

    expect(() => send("forged")).toThrow(/details changed/);
    send(file.name);

    const prune = () =>
      storage.prune(engine.store.state().runs, Date.now() + 25 * 3600000);

    prune();
    expect(storage.read(file.id).file).toEqual(file);
    gate.resolve("Next");
    const result = await until(engine, "completed", id);
    expect(result.entries.findLast((e) => e.kind === "request")).toMatchObject({
      text: "See attached files.",
      attachments: [file],
    });
    prune();
    expect(storage.read(file.id).file).toEqual(file);
  });

  it("orders, edits and removes queued messages, and saves each new turn only once", async () => {
    const gate = Promise.withResolvers<string>();
    const calls: string[] = [];

    const engine = boot(temporary(), async (run) => {
      const prompt = run.entries.findLast((e) => e.kind === "request")!.text;
      calls.push(prompt + ":" + run.model);

      if (prompt === "First") return gate.promise;

      return "Done";
    });

    const id = await start(engine);

    const change = (c: typeof QueueChange.Type) =>
      engine.act(queue(engine, id, c));

    const action = queue(engine, id, add("Second"));
    engine.act(action);
    expect(() => engine.act(action)).toThrow(/queue changed/);
    change(add("Third"));
    change(add("Fourth"));
    const [a, b, c] = engine.store.get(id).queue!.items;
    change(changes.Move.make({ item: b.id, position: 0 }));
    change(changes.Edit.make({ item: a.id, prompt: "Edited" }));
    change(changes.Remove.make({ item: c.id }));
    expect(() => change(add(" "))).toThrow(/request/);
    expect(() => change(add("a".repeat(120001)))).toThrow(/120,000/);
    expect(() =>
      change(
        changes.Add.make({
          provider: "claude-code",
          model: "",
          prompt: "missing",
        }),
      ),
    ).toThrow(/Missing CLI/);
    expect(
      engine.store.get(id).entries.filter((e) => e.kind === "request"),
    ).toHaveLength(1);
    gate.resolve("initial report");
    const result = await until(engine, "completed", id);
    expect(calls).toEqual([
      "First:",
      "Third:queued-model",
      "Edited:queued-model",
    ]);
    expect(result.checkpoints?.map((c) => c.index)).toEqual(
      result.entries.flatMap((e, i) => (e.kind === "request" ? [i] : [])),
    );
    expect(
      result.checkpoints?.every((c) => c.before && c.after && !c.warning),
    ).toBe(true);
    expect(result.queue?.items).toEqual([]);
    expect(
      result.entries.filter((e) => e.kind === "request").map((e) => e.text),
    ).toEqual(["First", "Third", "Edited"]);
  });

  it("keeps queued follow-ups paused when a project ends at blocked", async () => {
    const folder = temporary();
    const engine = boot(folder, async () => "Report");
    await until(engine, "waiting");
    const file = join(folder, "todo-app", "factory", "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replaceAll("verify", "blocked"),
    );
    const project = inspect("fixture", join(folder, "todo-app"), true);

    const id = engine.act(
      Action.cases.Start.make({
        project: project.id,
        revision: project.revision,
        prompt: "Check changes",
        provider: "factory",
        model: "",
        from: "",
      }),
    );

    const gate = await until(engine, "waiting", id);
    engine.act(queue(engine, id, add("Ship changes")));
    engine.act(
      Action.cases.Answer.make({
        id,
        version: gate.updated,
        approve: true,
        note: "",
      }),
    );
    const run = await until(engine, "completed", id);
    expect(visibleStatus(run)).toBe("blocked");
    const progress = factoryProgress(run.factory, run);
    expect(progress.visitStatus(progress.trail.at(-1)!)).toBe("blocked");
    expect(run.queue?.paused).toBe(true);
    expect(run.queue?.items.map((item) => item.prompt)).toEqual([
      "Ship changes",
    ]);
  });

  it("preserves the approval version, waits across restart, and pauses on rejection", async () => {
    const folder = temporary();
    const engine = boot(folder, async () => "OK");
    const id = await start(engine, false);
    const gate = await until(engine, "waiting", id);
    engine.act(queue(engine, id, add("Check next")));
    engine.close();
    const next = boot(folder, async () => "OK");
    expect(next.store.get(id).queue?.paused).toBe(true);

    const approve = (version: number, approve: boolean) =>
      next.act(Action.cases.Answer.make({ id, version, approve, note: "" }));

    approve(gate.updated, false);
    expect(next.store.get(id).queue?.paused).toBe(true);
    next.act(queue(next, id, changes.Resume.make({})));
    const waiting = await until(next, "waiting", id);
    expect(
      waiting.entries.filter((e) => e.kind === "request").map((e) => e.text),
    ).toEqual(["First", "Check next"]);
    next.act(queue(next, id, add("Final review")));
    approve(waiting.updated, true);
    const final = await until(next, "waiting", id);
    expect(final.entries.findLast((e) => e.kind === "request")?.text).toBe(
      "Final review",
    );
    expect(final.queue?.items).toHaveLength(0);
  });

  it("keeps queued work paused through manual pause, stop, stale stop and failure", async () => {
    const gate = Promise.withResolvers<string>();

    const engine = boot(temporary(), async (run, _, __, signal) => {
      const prompt = run.entries.findLast((e) => e.kind === "request")!.text;

      if (prompt === "First") return gate.promise;

      if (prompt === "Fail") throw Error("broken");

      if (prompt === "Stop")
        return new Promise<string>((_, reject) =>
          signal.addEventListener("abort", () => reject(Error("Stopped"))),
        );

      return "OK";
    });

    const id = await start(engine);

    const change = (c: typeof QueueChange.Type) =>
      engine.act(queue(engine, id, c));

    change(add("Stop"));
    change(add("Fail"));
    change(add("Last"));
    change(changes.Pause.make({}));
    gate.resolve("OK");
    const held = await until(engine, "completed", id);
    expect(held.queue?.items).toHaveLength(3);
    change(changes.Resume.make({}));
    expect(() => engine.act(Action.cases.Stop.make({ id, turn: 0 }))).toThrow(
      /different turn/,
    );
    engine.act(Action.cases.Stop.make({ id }));
    expect(engine.store.get(id).queue?.paused).toBe(true);
    change(changes.Resume.make({}));
    const failed = await until(engine, "failed", id);
    expect(failed.checkpoints?.at(-1)?.after?.tree).toBeTruthy();
    expect(failed.queue?.paused).toBe(true);
    expect(failed.queue?.items[0].prompt).toBe("Last");
    change(changes.Resume.make({}));
    expect((await until(engine, "completed", id)).queue?.items).toHaveLength(0);
  });
});

it("refreshes GitHub project links on restart independently of Actions availability", () => {
  const home = temporary();
  const path = initExample(temporary());
  const store = openStore(home, ["codex"]);
  store.put(inspect("local", path));
  store.close();

  git(path, "remote", "add", "origin", "git@github.com:acme/linked.git");
  const engine = boot(home);
  const loaded = engine.store.state().projects[0];
  expect(loaded.githubRepo).toBe("acme/linked");
  expect(loaded.actionsRepo).toBeUndefined();
  engine.close();

  git(path, "remote", "remove", "origin");
  expect(boot(home).store.state().projects[0].githubRepo).toBeUndefined();
});

it("discovers published thread PRs and retains unlink overrides through SQLite restart", async () => {
  const root = temporary();
  const engine = boot(root);
  const run = await until(engine, "waiting");
  const project = engine.store.state().projects[0];
  const repo = "acme/tools";
  git(project.path, "remote", "add", "origin", "https://github.com/" + repo);
  engine.store.put(inspect(project.id, project.path, true));
  const requests: string[] = [];

  const row = {
    number: 33,
    title: "Found on GitHub",
    state: "open",
    merged_at: null,
    user: { login: "dev" },
    head: { ref: run.branch, repo: { full_name: repo }, sha: run.base },
    base: { ref: "main", sha: run.base },
    updated_at: "now",
  };

  const lookup = async (path: string) => {
    requests.push(path);

    return [
      row,
      {
        ...row,
        number: 34,
        head: { ...row.head, repo: { full_name: "fork/tools" } },
      },
      { ...row, number: 35, head: { ...row.head, ref: "other" } },
      { ...row, number: 36, state: "closed" },
    ];
  };

  const scan = pullDiscovery(engine.store, lookup);
  await Effect.runPromise(scan);
  expect(requests).toEqual([]);
  git(
    project.path,
    "update-ref",
    "refs/remotes/origin/" + run.branch,
    run.base,
  );
  await Effect.runPromise(scan);
  expect(requests).toEqual([
    "repos/acme/tools/pulls?state=open&sort=updated&direction=desc&per_page=50&page=1",
  ]);
  const found = engine.store.get(run.id);
  expect(linkedPulls(found)).toEqual([
    { repo, number: 33, title: row.title, state: "open" },
  ]);
  expect(found.updated).toBe(run.updated);

  const change = (repo: string, link: boolean) =>
    Action.cases.LinkPull.make({
      id: run.id,
      pull: { repo, number: 33 },
      link,
    });

  expect(() => engine.act(change("../oops", true))).toThrow(/valid GitHub/);
  engine.act(change("ACME/TOOLS", false));
  engine.act(change("acme/other", true));
  engine.close();
  const next = boot(root);
  await Effect.runPromise(pullDiscovery(next.store, lookup));
  expect(requests).toHaveLength(2);
  expect(linkedPulls(next.store.get(run.id))).toEqual([
    { repo: "acme/other", number: 33 },
  ]);
  next.act(change(repo, true));
  await Effect.runPromise(pullDiscovery(next.store, lookup));
  const linked = next.store.get(run.id);
  expect(linkedPulls(linked)).toEqual([
    ...linkedPulls(found),
    { repo: "acme/other", number: 33 },
  ]);
  expect(linked.updated).toBe(run.updated);
  expect(linked.entries).toEqual(run.entries);
});

describe("scratch threads", () => {
  const start = (
    engine: ReturnType<typeof boot>,
    prompt = "Hello / world!",
    project = engine.store.state().scratch!,
  ) =>
    Action.cases.Start.make({
      project: project.id,
      revision: project.revision,
      direct: true,
      model: "",
      provider: "codex",
      prompt,
      from: "",
    });

  function side(run: Run, prompt = "") {
    return Action.cases.SideChat.make({
      id: run.id,
      expected: branchPoint(run, null),
      prompt,
      provider: "codex",
      model: "",
    });
  }

  it("shares only a side chat’s own messages and refuses stale cleanup across restart", async () => {
    const home = temporary();
    const engine = boot(home, async (r) => r.title + " answer");
    const id = engine.act(start(engine, "Parent request"));
    const parent = await until(engine, "completed", id);
    const empty = engine.act(side(parent));
    const blank = engine.store.get(empty);
    expect(blank.status).toBe("ready");
    expect(() => engine.act(side(blank, "Nested"))).toThrow(/parent/);

    const clean = Action.cases.DeleteSide.make({
      id: empty,
      version: blank.updated,
      unused: true,
    });

    engine.act(clean);
    expect(() => engine.store.get(empty)).toThrow(/Unknown thread/);
    const child = engine.act(side(parent, "Second opinion"));
    const reply = await until(engine, "completed", child);
    expect(reply.sideChat?.parent).toBe(id);
    expect(() =>
      engine.act({ ...clean, id: child, version: reply.updated }),
    ).toThrow(/changed/);
    expect(() =>
      engine.act({ ...clean, id, version: parent.updated, unused: false }),
    ).toThrow(/changed/);
    engine.close();
    const resumed = boot(home, async () => "Read it");

    const follow = {
      ...start(resumed, "Please read @thread(" + child + ")"),
      threadAccess: [child],
    };

    expect(() => resumed.act(follow)).toThrow(/unavailable/);
    resumed.act({ ...follow, from: id });
    const result = await until(resumed, "completed", id);
    const [context] = transcripts(resumed.store.state().runs, result);
    expect(context.text).toContain("Second opinion answer");
    expect(context.text).not.toContain("Parent request");
    expect(resumed.store.get(child).entries).toEqual(reply.entries);
  });

  it("stops and clears side work on archive, restores only affected chats and removes them with scratch history", async () => {
    const started = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();

    const engine = boot(temporary(), async (run, _, __, signal) => {
      if (run.title !== "Busy") return "OK";
      started.resolve();

      return new Promise<string>((_, reject) =>
        signal.addEventListener("abort", () => {
          stopped.resolve();
          reject(Error("Stopped"));
        }),
      );
    });

    const id = engine.act(start(engine));
    const parent = await until(engine, "completed", id);
    const prior = engine.act(side(parent, "Earlier"));
    await until(engine, "completed", prior);
    engine.act(Action.cases.Archive.make({ id: prior, value: true }));
    const busy = engine.act(side(parent, "Busy"));
    await started.promise;
    engine.act(
      Action.cases.Queue.make({
        id: busy,
        revision: 0,
        change: QueueChange.cases.Add.make({
          prompt: "Next",
          provider: "codex",
          model: "",
        }),
      }),
    );
    const archive = Action.cases.Archive.make({ id, value: true });
    const result = await engine.handle(archive);
    await stopped.promise;
    expect(engine.store.get(busy)).toMatchObject({
      archived: true,
      status: "cancelled",
      queue: { items: [] },
      sideChat: { withParent: true },
    });
    expect(() => engine.act(side(engine.store.get(id), "No"))).toThrow(
      /parent/,
    );

    if (!("receipt" in result) || !Schema.is(Receipt)(result.receipt))
      throw Error("Missing archive receipt");
    engine.act(
      Action.cases.UndoSidebar.make({ tokens: [result.receipt.token] }),
    );
    expect(engine.store.get(prior).archived).toBe(true);
    expect(engine.store.get(busy)).toMatchObject({
      archived: false,
      status: "cancelled",
      sideChat: { withParent: false },
    });
    engine.act(archive);
    const archived = engine.store.get(id);
    engine.act(
      Action.cases.DeleteScratch.make({
        id,
        version: archived.updated,
        archive: archived.sidebarVersion!,
      }),
    );

    for (const thread of [prior, busy, id])
      expect(() => engine.store.get(thread)).toThrow(/Unknown thread/);
  });

  function branch(
    run: Run,
    reply: number | null = run.entries.findLastIndex(
      (e) => e.kind === "result",
    ),
  ) {
    return Action.cases.BranchThread.make({
      id: run.id,
      title: "Related conversation",
      reply,
      expected: branchPoint(run, reply),
    });
  }

  async function rewindFixture() {
    const home = temporary();

    const engine = boot(
      home,
      async (run, _worker, _task, _signal, progress) => {
        const prompt = run.entries.findLast((e) => e.kind === "request")!.text;
        writeFileSync(join(run.cwd, "draft.txt"), prompt);
        progress("Usage", undefined, undefined, undefined, {
          usage: {
            models: [
              { model: "test", input: 10, output: 2, read: 0, write: 0 },
            ],
            limits: [],
          },
        });

        return prompt + " reply";
      },
    );

    const project = engine.act(
      Action.cases.Add.make({ path: initExample(temporary()) }),
    );

    const p = engine.store.state().projects.find((p) => p.id === project)!;
    const cmd = start(engine, "first", p);
    const id = engine.act(cmd);
    const first = await until(engine, "completed", id);
    engine.act({ ...cmd, from: id, prompt: "second" });
    const second = await until(engine, "completed", id);
    const index = second.entries.findLastIndex((e) => e.kind === "request");

    const action = Action.cases.CheckRewind.make({
      id,
      index,
      version: second.updated,
    });

    async function check(session = false, version = action.version) {
      const result = await engine.handle({ ...action, version }, () => session);

      if (!("rewindPlan" in result)) throw Error("No review.");

      return Schema.decodeUnknownSync(RewindPlan)(result.rewindPlan);
    }

    const confirm = (token: string, files = true) =>
      Action.cases.Rewind.make({ id, token, files });

    return {
      engine,
      home,
      cmd,
      id,
      first,
      second,
      action,
      check,
      confirm,
      index,
      p,
      cwd: first.cwd,
    };
  }

  it("keeps a new session out of earlier history and starts side chats from the new context", async () => {
    const { engine, cmd, id, second } = await rewindFixture();
    engine.act({ ...cmd, from: id, prompt: " /clear " });
    const cleared = engine.store.get(id);
    expect(cleared.entries.slice(0, -1)).toEqual(second.entries);
    expect(cleared.entries.at(-1)?.newSession).toBe(true);
    expect(cleared.checkpoints).toEqual(second.checkpoints);
    expect(cleared.diff).toEqual(second.diff);
    const child = engine.act(side(cleared));
    expect(engine.store.get(child).entries).toEqual([]);
    engine.act({ ...cmd, from: id, prompt: "fresh" });
    const finished = await until(engine, "completed", id);
    const prompt = handoff(finished, [], { tokenCap: 1, details: true });
    expect(JSON.stringify(prompt)).not.toMatch(/first|second/);
    expect(prompt.history).toEqual([]);
    expect(prompt.context).toContain("fresh");
    const nextChild = engine.act(side(finished));
    expect(engine.store.get(nextChild).entries.map((e) => e.text)).toEqual([
      "fresh",
      "fresh reply",
    ]);
  });

  it("rewinds a conversation across restart without reusing charges or removed events", async () => {
    const {
      engine,
      home,
      cmd,
      id,
      first,
      second,
      action,
      check,
      confirm,
      cwd,
    } = await rewindFixture();

    engine.act({ ...cmd, from: id, prompt: "third" });
    const third = await until(engine, "completed", id);
    await expect(engine.handle(action)).rejects.toThrow("idle");
    const checked = await check(false, third.updated);
    expect(checked).toMatchObject({
      prompt: "second",
      turns: 2,
      problem: "",
    });
    const request = confirm(checked.token, false);
    await engine.handle(request);
    await expect(engine.handle(request)).rejects.toThrow();
    expect(readFileSync(join(cwd, "draft.txt"), "utf8")).toEqual("third");
    engine.close();
    const reopened = boot(home, async () => "new reply");
    const run = reopened.store.get(id);
    expect(run.entries).toEqual(first.entries);
    expect(run.checkpoints).toEqual(first.checkpoints);
    expect(run.usage?.map((row) => row.request)).toEqual([0, -1, -1]);
    expect(run.rewindDraft?.prompt).toEqual("second");
    expect(run.updated).toBeGreaterThan(second.updated);
    expect(() => reopened.act({ ...cmd, from: id })).toThrow("follow-up");
    reopened.act({
      ...cmd,
      from: id,
      prompt: "instead",
      workspaceVersion: run.workspaceVersion!,
    });
    const result = await until(reopened, "completed", id);
    expect(result.rewindDraft).toBeNull();
    expect(result.entries.map((e) => e.text).join(" ")).not.toMatch(
      /second|third/,
    );
    expect(result.entries.at(-1)?.text).toBe("new reply");
  });

  it("rewind checks live sessions, shared folders and changes since review before touching files", async () => {
    const { engine, check, confirm, id, cwd, second } = await rewindFixture();
    const file = join(cwd, "draft.txt");
    expect((await check(true)).problem).toContain("terminals");
    const preview = await check();
    expect(preview.paths).toEqual(["draft.txt"]);
    await expect(
      engine.handle(confirm(preview.token), () => true),
    ).rejects.toThrow("terminals");
    const reviewed = await check();
    writeFileSync(file, "manual edit");
    await expect(engine.handle(confirm(reviewed.token))).rejects.toThrow(
      "changed",
    );
    expect(engine.store.get(id).entries).toEqual(second.entries);
    const plan = await check();
    engine.act(branch(second, null));
    await expect(engine.handle(confirm(plan.token))).rejects.toThrow("shares");
    expect((await check()).problem).toContain("shares");
    expect(readFileSync(file, "utf8")).toBe("manual edit");
    await engine.handle(confirm((await check()).token, false));
    expect(engine.store.get(id).status).toBe("ready");
  });

  it("refuses a file rewind that would overwrite an ignored file", async () => {
    const { cwd, check, confirm, engine, second, id } = await rewindFixture();
    writeFileSync(join(cwd, ".gitignore"), "draft.txt\n");
    writeFileSync(join(cwd, "draft.txt"), "ignored contents");
    const plan = await check();
    expect(plan.problem).not.toBe("");
    await expect(engine.handle(confirm(plan.token))).rejects.toThrow();
    expect(readFileSync(join(cwd, "draft.txt"), "utf8")).toBe(
      "ignored contents",
    );
    expect(engine.store.get(id).entries).toEqual(second.entries);
  });

  it("rewinds files after save failure recovery, preserving staging, ignored content and HEAD", async () => {
    const { engine, check, confirm, home, cwd, second, index, p, first, id } =
      await rewindFixture();

    const live = join(cwd, "draft.txt");
    git(cwd, "add", "draft.txt");
    const staged = git(cwd, "write-tree");
    const head = git(cwd, "rev-parse", "HEAD");
    writeFileSync(live, "later");
    writeFileSync(join(cwd, ".gitignore"), "secret\n");
    writeFileSync(join(cwd, "secret"), "private");
    writeFileSync(join(cwd, "untracked"), "local");
    const { revision } = rewindFiles(home, second, p, index, [second]);
    expect(() =>
      rewindFiles(home, second, p, index, [second], {
        revision,
        save: () => {
          throw Error("disk full");
        },
      }),
    ).toThrow("disk full");
    expect(readFileSync(live, "utf8")).toBe("later");
    expect(readFileSync(join(cwd, "untracked"), "utf8")).toBe("local");
    const preview = await check();
    expect(preview.problem).toBe("");
    expect(preview.paths).toEqual([".gitignore", "draft.txt", "untracked"]);
    await engine.handle(confirm(preview.token));
    expect(engine.store.get(id).entries).toEqual(first.entries);
    expect(git(cwd, "write-tree")).toBe(staged);
    expect(git(cwd, "rev-parse", "HEAD")).toBe(head);
    expect(readFileSync(live, "utf8")).toBe("first");
    expect(readFileSync(join(cwd, "secret"), "utf8")).toBe("private");
    expect(() => readFileSync(join(cwd, "untracked"))).toThrow();
  });

  it("keeps invocation counts on their own requests through failure, fork and restart", async () => {
    const home = temporary();
    let fail = false;

    const engine = boot(
      home,
      async (_run, _worker, _task, _signal, progress) => {
        const usage = {
          models: [{ model: "", input: 10, output: 5, write: 0, read: 0 }],
          limits: [],
        };

        progress("Usage", undefined, undefined, undefined, { usage });
        progress("Usage", undefined, undefined, undefined, { usage });

        if (fail) throw Error("process failed after reporting usage");

        return "Done";
      },
    );

    const id = engine.act({ ...start(engine), model: "configured" });
    const first = await until(engine, "completed", id);
    expect(first.usage).toHaveLength(1);
    expect(first.usage?.[0]).toMatchObject({
      request: 0,
      provider: "codex",
      models: [{ model: "configured" }],
    });
    expect(first.entries.some((e) => e.text === "Usage")).toBe(false);
    const child = engine.act(branch(first));
    expect(engine.store.get(child).usage).toBeUndefined();
    fail = true;
    engine.act({ ...start(engine, "Follow up"), from: id });
    const second = await until(engine, "failed", id);
    expect(second.usage?.map((row) => row.request)).toEqual([
      0,
      second.entries.findLastIndex((e) => e.kind === "request"),
    ]);
    engine.close();
    const restarted = boot(home);
    expect(restarted.store.get(id).usage).toEqual(second.usage);
    expect(restarted.store.get(child).usage).toBeUndefined();
  });

  it("forks only through the specified result, keeps references and isolates automation across restart", async () => {
    const home = temporary();
    const engine = boot(home, async () => "Recorded reply");
    const id = engine.act({ ...start(engine), effort: "high" });
    const first = await until(engine, "completed", id);
    expect(first.entries.at(-1)?.agent?.effort).toBe("high");
    const fork = branch(first);
    const ref = { repo: "example/account", number: 3 };
    engine.act({ ...start(engine, "Private later message"), from: id });
    const second = await until(engine, "completed", id);
    engine.store.save({
      ...second,
      organization: { pinned: true, settled: false, group: "Research" },
      pullLinks: { items: [ref], dismissed: [] },
      watches: [
        {
          ...ref,
          token: "main",
          snapshot: null,
          checked: 0,
          errors: 0,
          commentTurns: 0,
          pending: [],
          stopped: "",
        },
      ],
      queue: {
        revision: 1,
        paused: true,
        items: [
          {
            id: "pending",
            prompt: "Should stay in parent",
            provider: "codex",
            model: "",
          },
        ],
      },
    });
    const child = engine.act(fork);
    const copy = engine.store.get(child);
    expect(copy.entries).toEqual(first.entries);
    expect(copy.effort).toBe("high");
    expect(second.effort).toBe("");
    expect(copy.origin).toMatchObject({
      thread: id,
      root: id,
      reply: first.entries.length - 1,
    });
    expect(copy.status).toBe("ready");
    expect(copy.queue).toBeUndefined();
    expect(copy.watches).toBeUndefined();
    expect(linkedPulls(copy)).toEqual([ref]);
    expect(copy.organization).toEqual({
      group: "Research",
      pinned: false,
      settled: false,
    });
    expect(groupKey(copy)).toEqual(groupKey(engine.store.get(id)));
    expect(engine.store.get(id).watches?.[0]?.token).toBe("main");
    expect(() => engine.act(branch(first, 0))).toThrow(/completed reply/);
    const fresh = engine.act(branch(copy, null));
    expect(engine.store.get(fresh).entries).toEqual([]);
    expect(linkedPulls(engine.store.get(fresh))).toEqual([]);
    engine.act(Action.cases.Promote.make({ id: child }));
    expect(() => engine.act(fork)).toThrow(/available local thread/);
    engine.close();
    const restored = boot(home);
    const project = restored.store.get(child).project;
    expect(project).not.toBe("scratch");

    for (const thread of [child, fresh, id]) {
      expect(restored.store.get(thread)).toMatchObject({
        cwd: first.cwd,
        project,
      });
    }

    expect(restored.store.get(child).entries).toEqual(first.entries);
    expect(restored.store.get(id).queue?.items[0]?.id).toBe("pending");
    expect(restored.store.get(fresh).origin?.root).toBe(id);
  });

  it("holds one reviewed merge across a restart and rejects stale or conflicting transfers", async () => {
    const home = temporary();
    const engine = boot(home, async (r) => r.title + " findings");
    const startRequest = start(engine, "Parent");
    const parent = engine.act(startRequest);
    const base = await until(engine, "completed", parent);
    const fork = engine.act({ ...branch(base), title: "First" });
    const other = engine.act({ ...branch(base), title: "Second" });

    const transfer = (id: string, target = parent, token = "") =>
      Action.cases.MergeBack.make({
        id,
        target,
        token,
        reply: engine.store
          .get(id)
          .entries.findLastIndex((e) => e.kind === "result"),
      });

    expect(() => engine.act(transfer(fork))).toThrow(/completed reply/);

    for (const id of [fork, other]) {
      engine.act({ ...startRequest, from: id, prompt: "Explore" });
      await until(engine, "completed", id);
    }

    expect(() => engine.act(transfer(fork, other))).toThrow(/completed reply/);
    engine.act(transfer(fork));
    const previous = engine.store.get(parent).pendingMerge!;
    expect(previous.text).toContain("First findings");
    expect(previous.text).not.toContain("Parent");
    expect(() => engine.act(transfer(other))).toThrow(/another fork/);
    expect(() => engine.act(transfer(fork))).toThrow(/changed/);
    engine.act(transfer(fork, parent, previous.token));
    expect(() =>
      engine.act(
        Action.cases.DiscardMerge.make({ id: parent, token: previous.token }),
      ),
    ).toThrow(/current fork/);
    engine.close();
    const reopened = boot(home, async () => "Applied");
    const pending = reopened.store.get(parent).pendingMerge!;
    expect(pending.source).toBe(fork);
    const request = { ...startRequest, from: parent, prompt: "Apply" };
    expect(() => reopened.act(request)).toThrow(/context changed/);
    reopened.act({ ...request, mergeToken: pending.token });
    const result = await until(reopened, "completed", parent);
    expect(result.pendingMerge).toBeNull();
    expect(
      result.entries.findLast((e) => e.kind === "request")?.merged,
    ).toEqual(pending);
    expect(() =>
      reopened.act({ ...request, mergeToken: pending.token }),
    ).toThrow(/context changed/);
  });

  it("serializes agents, saves and Git mutations across separate conversations in one checkout", async () => {
    const home = temporary();
    let release = () => {};

    const pending = new Promise<string>((resolve) => {
      release = () => resolve("Finished");
    });

    const engine = boot(home, async (run) => {
      if (run.origin) return pending;
      writeFileSync(join(run.cwd, "shared.txt"), "original");

      return "Original reply";
    });

    const project = engine.act(
      Action.cases.Add.make({ path: initExample(temporary()) }),
    );

    const p = engine.store.state().projects.find((p) => p.id === project)!;
    const cmd = start(engine, "Work here", p);
    const id = engine.act(cmd);
    const source = await until(engine, "completed", id);
    const fork = engine.act(branch(source));
    const adapter = localAdapters(home, new Map()).files;

    const file = adapter.worktreeFiles(
      source.cwd,
      FileRequest.cases.Read.make({ path: "shared.txt" }),
    ).file!;

    const status = adapter.review(source, GitRequest.cases.Status.make({}));
    engine.act({ ...cmd, from: fork });
    expect(() => engine.act({ ...cmd, from: id })).toThrow("Another thread");
    await expect(
      engine.handle(
        Action.cases.Files.make({
          id,
          request: FileRequest.cases.Save.make({ ...file, text: "unsafe" }),
        }),
      ),
    ).rejects.toThrow("Finish the run");
    await expect(
      engine.handle(
        Action.cases.Git.make({
          id,
          request: GitRequest.cases.Stage.make({
            path: "shared.txt",
            revision: status.revision,
          }),
        }),
      ),
    ).rejects.toThrow("Finish the run");
    release();
    await until(engine, "completed", fork);
    await engine.handle(
      Action.cases.Files.make({
        id,
        request: FileRequest.cases.Save.make({
          ...file,
          text: "after completion",
        }),
      }),
    );
    expect(readFileSync(join(source.cwd, "shared.txt"), "utf8")).toEqual(
      "after completion",
    );
    expect(engine.store.get(id).entries).toEqual(source.entries);
  });

  it("retains a fork's historical checkpoint when its former project is removed", async () => {
    const home = temporary();

    const engine = boot(home, async (run) => {
      writeFileSync(join(run.cwd, "kept.txt"), "old contents");

      return "Recorded";
    });

    const add = () =>
      engine.act(Action.cases.Add.make({ path: initExample(temporary()) }));

    const first = add();
    const other = add();
    const p = engine.store.state().projects.find((p) => p.id === first)!;
    const dest = engine.store.state().projects.find((p) => p.id === other)!;
    const id = engine.act(start(engine, "First turn", p));
    const source = await until(engine, "completed", id);
    const forkId = engine.act(branch(source));
    const fork = engine.store.get(forkId);
    engine.act(
      Action.cases.MoveThread.make({
        id: forkId,
        expected: workspaceStamp(fork),
        target: MoveTarget.cases.Project.make({
          id: other,
          path: dest.path,
          revision: dest.revision,
        }),
      }),
    );
    engine.act(
      Action.cases.Remove.make({
        id: first,
        expected: projectImpact(engine.store.state(), first).expected,
      }),
    );
    const adapter = localAdapters(home, new Map()).files;
    expect(
      adapter.review(
        engine.store.get(forkId),
        GitRequest.cases.InspectTurn.make({ index: 0 }),
      ).patch,
    ).toContain("old contents");
    engine.act(
      Action.cases.Remove.make({
        id: other,
        expected: projectImpact(engine.store.state(), other).expected,
      }),
    );
    expect(() =>
      readFileSync(join(home, "checkpoints", id, "objects")),
    ).toThrow(/ENOENT/);
  });

  it("moves a worktree into its project root without reusing stale file writes, sends, or Git checkpoints", async () => {
    const home = temporary();

    const engine = boot(home, async (run) => {
      writeFileSync(join(run.cwd, "same.txt"), "same");

      return "Done";
    });

    const path = initExample(temporary());
    const project = engine.act(Action.cases.Add.make({ path }));
    const p = engine.store.state().projects.find((p) => p.id === project)!;
    const command = start(engine, "Worktree task", p);
    const id = engine.act(command);
    const run = await until(engine, "completed", id);
    const adapters = localAdapters(home, new Map()).files;

    const file = adapters.worktreeFiles(
      run.cwd,
      FileRequest.cases.Read.make({ path: "same.txt" }),
    ).file!;

    const status = adapters.review(run, GitRequest.cases.Status.make({}));
    writeFileSync(join(path, "same.txt"), "same");

    const action = Action.cases.MoveThread.make({
      id,
      expected: workspaceStamp(run),
      target: MoveTarget.cases.Project.make({
        id: project,
        path: p.path,
        revision: p.revision,
      }),
    });

    const chat = engine.act(side(run));
    engine.act(action);
    const moved = engine.store.get(id);
    expect(engine.store.get(chat)).toMatchObject({
      cwd: p.path,
      project: p.id,
      sideChat: { parent: id },
    });
    expect(moved.cwd).toEqual(p.path);
    expect(moved.entries.slice(0, run.entries.length)).toEqual(run.entries);
    expect(
      adapters.review(moved, GitRequest.cases.InspectTurn.make({ index: 0 }))
        .patch,
    ).toContain("same.txt");
    expect(() => engine.act(action)).toThrow(/changed/);
    expect(() => engine.act({ ...command, from: id })).toThrow(/follow-up/);
    await expect(
      engine.handle(
        Action.cases.Files.make({
          id,
          request: FileRequest.cases.Save.make({
            ...file,
            text: "stale write",
          }),
        }),
      ),
    ).rejects.toThrow(/changed/);
    await expect(
      engine.handle(
        Action.cases.Git.make({
          id,
          request: GitRequest.cases.Stage.make({
            path: "same.txt",
            revision: status.revision,
          }),
        }),
      ),
    ).rejects.toThrow(/changed/);
    expect(readFileSync(join(p.path, "same.txt"), "utf8")).toEqual("same");
    expect(readFileSync(join(run.cwd, "same.txt"), "utf8")).toEqual("same");
    engine.close();
    const restored = boot(home, async () => "Another turn");
    expect(restored.store.get(id)).toEqual(moved);
    restored.act({
      ...command,
      from: id,
      workspaceVersion: moved.workspaceVersion!,
    });
    expect((await until(restored, "completed", id)).entries.at(-1)?.text).toBe(
      "Another turn",
    );
  });

  it("preserves project identity through refresh, archive and relocation and rejects stale confirmations", async () => {
    const home = temporary();
    const engine = boot(home, async () => "Done");
    const path = initExample(temporary());
    const id = engine.act(Action.cases.Add.make({ path }));

    const find = () =>
      engine.store.state().projects.find((item) => item.id === id)!;

    const profile = {
      ...defaultProfile,
      alias: "Orchard",
      icon: "Star",
      color: "Purple",
      archived: true,
    } as const;

    const update = Action.cases.UpdateProject.make({
      id,
      expected: defaultProfile,
      profile,
    });

    engine.act(update);
    expect(() => engine.act(update)).toThrow(/settings changed/);
    engine.act(Action.cases.Refresh.make({ id }));
    expect(find()).toMatchObject({ name: "Orchard", profile });
    const before = projectImpact(engine.store.state(), id).expected;
    const thread = engine.act(start(engine, "Independent worktree", find()));
    const done = await until(engine, "completed", thread);
    expect(() =>
      engine.act(Action.cases.Remove.make({ id, expected: before })),
    ).toThrow(/changed/);
    const expected = projectImpact(engine.store.state(), id).expected;

    const change = (path: string) =>
      Action.cases.RelocateProject.make({ id, path, expected });

    expect(() => engine.act(change(path))).toThrow(/in use/);
    expect(() => engine.act(change(temporary()))).toThrow(/Git repository/);
    const replacement = initExample(temporary());
    engine.act(change(replacement));
    expect(engine.store.get(thread)).toEqual(done);
    expect(() => engine.act(change(path))).toThrow(/changed/);
    engine.close();
    const again = boot(home);
    expect(
      again.store.state().projects.find((item) => item.id === id),
    ).toMatchObject({
      name: "Orchard",
      path: realpathSync(replacement),
      profile,
    });
    again.act(
      Action.cases.UpdateProject.make({
        id,
        expected: profile,
        profile: defaultProfile,
      }),
    );
    expect(
      again.store.state().projects.find((item) => item.id === id)?.name,
    ).toBe("todo-app");
  });

  it("reassigns idle root threads together and blocks removal and moves during active work", async () => {
    const pending = Promise.withResolvers<string>();
    const engine = boot(temporary(), async () => pending.promise);

    const id = engine.act(
      Action.cases.Add.make({ path: temporary(), folder: true }),
    );

    const project = engine.store
      .state()
      .projects.find((item) => item.id === id)!;

    const path = realpathSync(temporary());
    const thread = engine.act(start(engine, "Root", project));
    const review = () => projectImpact(engine.store.state(), id).expected;
    expect(() =>
      engine.act(Action.cases.Remove.make({ id, expected: review() })),
    ).toThrow(/active runs/);
    expect(() =>
      engine.act(
        Action.cases.RelocateProject.make({ id, path, expected: review() }),
      ),
    ).toThrow(/active runs/);
    pending.resolve("Done");
    const done = await until(engine, "completed", thread);
    const chat = engine.act(side(done));
    engine.act(
      Action.cases.RelocateProject.make({ id, path, expected: review() }),
    );

    for (const key of [thread, chat])
      expect(engine.store.get(key)).toMatchObject({ cwd: path, project: id });
    expect(engine.store.get(thread).workspaceVersion).not.toBe(
      done.workspaceVersion,
    );
  });

  it("repairs all shared roots in one transaction and frees the previous project path", async () => {
    const home = temporary();
    const engine = boot(home, async () => "Done");
    const path = join(temporary(), "shared");
    mkdirSync(path);
    const project = engine.act(Action.cases.Add.make({ path, folder: true }));
    const p = engine.store.state().projects.find((p) => p.id === project)!;
    const command = start(engine, "Use shared folder", p);
    const id = engine.act(command);
    await until(engine, "completed", id);
    const peer = engine.act(command);
    await until(engine, "completed", peer);
    const replacement = p.path + "-renamed";
    renameSync(p.path, replacement);
    engine.act({ ...command, from: id });
    const missing = await until(engine, "failed", id);
    expect(missing.missing).toBe(true);

    const fix = (shared: boolean) =>
      Action.cases.MoveThread.make({
        id,
        expected: workspaceStamp(missing),
        target: MoveTarget.cases.Folder.make({ shared, path: replacement }),
      });

    expect(() => engine.act(fix(false))).toThrow(/missing workspace/);
    engine.act(fix(true));
    engine.close();
    const restored = boot(home);

    for (const thread of [peer, id])
      expect(restored.store.get(thread)).toMatchObject({
        cwd: replacement,
        project,
        missing: false,
      });
    expect(
      restored.store.state().projects.find((p) => p.id === project)?.path,
    ).toBe(replacement);
    mkdirSync(path);
    expect(
      restored.act(Action.cases.Add.make({ path, folder: true })),
    ).not.toBe(project);
  });

  it("replaces a missing isolated checkout without changing other worktrees", async () => {
    const engine = boot(temporary(), async () => "Done");

    const project = engine.act(
      Action.cases.Add.make({ path: initExample(temporary()) }),
    );

    const p = engine.store.state().projects.find((p) => p.id === project)!;
    const cmd = start(engine, "Use checkout", p);
    const first = engine.act(cmd);
    const second = engine.act(cmd);
    const run = await until(engine, "completed", first);
    const peer = await until(engine, "completed", second);
    renameSync(run.cwd, run.cwd + "-old");
    engine.act({ ...cmd, from: first });
    const missing = await until(engine, "failed", first);
    const replacement = inspect("new", initExample(temporary()));
    engine.act(
      Action.cases.MoveThread.make({
        id: first,
        expected: workspaceStamp(missing),
        target: MoveTarget.cases.Folder.make({
          path: replacement.path,
          shared: false,
        }),
      }),
    );
    expect(engine.store.get(first)).toMatchObject({
      cwd: replacement.path,
      project,
      missing: false,
    });
    expect(engine.store.get(second)).toEqual(peer);
    expect(
      engine.store.state().projects.find((item) => item.id === project),
    ).toEqual(p);
  });

  it("keeps isolated folders across restarts, promotes in place and leaves user files unstaged", async () => {
    const home = temporary();

    const agent: Agent = async (run) => {
      writeFileSync(join(run.cwd, "notes.txt"), run.id);

      return "Done";
    };

    const engine = boot(home, agent);
    const id = engine.act(start(engine));
    const other = engine.act(start(engine));

    const [first, second] = await Promise.all([
      until(engine, "completed", id),
      until(engine, "completed", other),
    ]);

    expect(first.cwd).not.toBe(second.cwd);
    expect(first.cwd).toMatch(
      /\/scratch\/\d{4}-\d{2}-\d{2}-hello-world-[a-f0-9]{8}$/,
    );
    expect(first.checkpoints).toBeUndefined();
    expect(first.diff).toBe("");
    expect(first.branch).toBe("");
    expect(engine.store.state().projects.map((p) => p.id)).toEqual(["fixture"]);
    await expect(
      engine.handle(
        Action.cases.Git.make({
          id,
          request: GitRequest.cases.Status.make({}),
        }),
      ),
    ).rejects.toThrow("Initialize Git");
    engine.close();

    const restored = boot(home, agent);
    expect(restored.store.get(id).cwd).toBe(first.cwd);
    const request = start(restored, "Continue");
    restored.act(Action.cases.Start.make({ ...request, from: id }));
    await until(restored, "completed", id);
    restored.act(Action.cases.Promote.make({ id }));
    const promoted = restored.store.get(id);
    expect(promoted.entries.filter((e) => e.kind === "request")).toHaveLength(
      2,
    );
    expect(promoted.project).not.toBe("scratch");
    expect(promoted.cwd).toBe(first.cwd);
    expect(restored.store.get(other).project).toBe("scratch");

    const p = restored.store
      .state()
      .projects.find((p) => p.id === promoted.project)!;

    expect(p.folder).toBe(true);
    const shared = restored.act(start(restored, "Same place", p));
    expect((await until(restored, "completed", shared)).cwd).toBe(first.cwd);
    restored.act(Action.cases.InitializeGit.make({ project: p.id }));
    expect(git(first.cwd, "ls-files")).toBe("");
    expect(git(first.cwd, "status", "--short")).toContain("?? notes.txt");
    expect(restored.store.get(shared).base).toBe(
      git(first.cwd, "rev-parse", "HEAD").trim(),
    );
    expect(restored.store.get(id).folder).toBe(false);
    restored.close();

    const again = boot(home, agent);

    const initialized = again.store
      .state()
      .projects.find((item) => item.id === p.id)!;

    const worktree = again.act(start(again, "In a worktree", initialized));
    expect((await until(again, "completed", worktree)).cwd).not.toBe(first.cwd);
    again.act(
      Action.cases.Remove.make({
        id: p.id,
        expected: projectImpact(again.store.state(), p.id).expected,
      }),
    );
    expect(() => again.store.get(id)).toThrow("Unknown thread");
    expect(again.store.get(other).cwd).toBe(second.cwd);
    expect(readFileSync(join(first.cwd, "notes.txt"), "utf8")).toBe(shared);
  });

  it("requires the current archive before deleting a scratch conversation", async () => {
    const engine = boot(temporary(), async () => "Hi");
    const id = engine.act(start(engine));
    const r = await until(engine, "completed", id);

    const archived = (value: boolean) =>
      engine.act(Action.cases.Archive.make({ id, value }));

    const remove = () =>
      Action.cases.DeleteScratch.make({
        id,
        version: r.updated,
        archive: engine.store.get(id).sidebarVersion ?? "",
      });

    expect(() => engine.act(remove())).toThrow("archived");
    archived(true);
    const stale = remove();
    archived(false);
    archived(true);
    expect(() => engine.act(stale)).toThrow("archived");
    engine.act(remove());
    expect(() => engine.store.get(id)).toThrow("Unknown thread");
  });

  it("allows scratch threads below an unrelated .git/gk directory", async () => {
    const user = temporary();
    mkdirSync(join(user, ".git", "gk"), { recursive: true });
    const home = join(user, ".foundry-local");
    const engine = boot(home, async () => "Done");
    expect(engine.store.state().scratch?.problem).toBe("");
    const id = engine.act(start(engine));
    const run = await until(engine, "completed", id);
    expect(run.cwd).toContain(join(realpathSync(home), "scratch") + "/");
  });

  it("rejects scratch folders in linked worktrees and bare repositories", () => {
    const repo = initExample(temporary());
    const parent = temporary();
    const linked = join(parent, "linked");
    const bare = join(parent, "bare");
    git(repo, "worktree", "add", "--detach", linked);
    git(parent, "init", "--bare", bare);

    for (const root of [linked, bare]) {
      const engine = boot(join(root, "data"));
      expect(engine.store.state().scratch?.problem).toContain(
        "inside a Git repository",
      );
    }
  });

  it("refuses a scratch root under Git or a symlink, including changes after startup", () => {
    const home = temporary();
    const engine = boot(home);
    const request = start(engine);
    symlinkSync(temporary(), join(home, "scratch"));
    expect(() => engine.act(request)).toThrow("symbolic links");
    rmSync(join(home, "scratch"));
    git(home, "init", "-b", "main");
    expect(() => engine.act(request)).toThrow("inside a Git repository");
    expect(engine.store.state().runs.some((r) => r.folder)).toBe(false);
  });

  it("does not promote a running thread or launch two threads in the same folder", async () => {
    const home = temporary();
    let done = () => {};

    const reply = new Promise<string>((resolve) => {
      done = () => resolve("Done");
    });

    const engine = boot(home, () => reply);

    const id = engine.act(start(engine));
    expect(() => engine.act(Action.cases.Promote.make({ id }))).toThrow("idle");
    done();
    await until(engine, "completed", id);
    engine.act(Action.cases.Promote.make({ id }));

    const project = engine.store
      .state()
      .projects.find((p) => p.id === engine.store.get(id).project)!;

    const request = start(engine, "New task", project);
    engine.act(request);
    expect(() => engine.act(request)).toThrow("Another thread");
    expect(() =>
      engine.act(Action.cases.InitializeGit.make({ project: project.id })),
    ).toThrow("Finish active work");
  });
});
