import { Effect, Exit, Scope } from "effect";
import { afterEach, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/adapters/sqlite.ts";
import { makeEngine } from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
import { recoveryDefaults } from "../shared/recovery.ts";
import { Action, type Run } from "../shared/contracts.ts";
import type { Agent } from "../server/ports.ts";

const cleanup: Array<() => void> = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function crash(boundary: string) {
  const home = mkdtempSync(join(tmpdir(), "factory-crash-"));
  cleanup.push(() => rmSync(home, { force: true, recursive: true }));

  const result = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "restartChild.ts"), home, boundary],
    { encoding: "utf8", timeout: 10000 },
  );

  expect(result.signal, result.stderr).toBe("SIGKILL");

  return home;
}

function open(home: string, agent: Agent) {
  const store = openStore(home, ["codex"]);
  const scope = Effect.runSync(Scope.make());

  const engine = makeEngine(
    { store, ...localAdapters(home, new Map(), agent) },
    scope,
  );

  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    Effect.runSync(Scope.close(scope, Exit.void));
    store.close();
  }

  cleanup.push(close);
  const read = () => store.state().runs[0];

  const until = (status: Run["status"]) =>
    new Promise<Run>((resolve, reject) => {
      const check = () => {
        const r = read();

        if (r.status === status) {
          off();
          resolve(r);
        } else if (r.status !== "running") {
          off();
          reject(Error(JSON.stringify(r.entries.at(-1))));
        }
      };

      const off = store.subscribe(check);
      check();
    });

  return { engine, read, close, until };
}

it("continues an interrupted conversation only once without duplicating its user request", async () => {
  const home = crash("agent");
  const calls: string[] = [];

  const { engine, until } = open(home, async (_r, _w, p) => {
    calls.push(p);

    return "done";
  });

  engine.initialize();
  engine.initialize();
  const run = await until("completed");
  expect(calls).toHaveLength(1);
  expect(calls[0]).toContain("continuation after a server restart");
  expect(run.entries.filter((e) => e.kind === "request")).toHaveLength(1);
  expect(run.entries.at(-1)?.text).toBe("done");
});

it.each(["worker-receipt", "routing-receipt", "result", "selected", "gate"])(
  "recovers a factory at %s without repeating a worker, decision or gate",
  async (phase) => {
    const home = crash(phase);
    const calls = readFileSync(join(home, "calls"), "utf8").trim().split("\n");

    const { engine, until } = open(home, async (_run, worker) => {
      calls.push(worker.id);

      return worker.role === "foreman" ? "[1]" : "saved";
    });

    engine.initialize();
    const waiting = await until("waiting");
    expect(calls).toEqual(["investigator", "foreman", "developer", "reviewer"]);
    engine.act(
      Action.cases.Answer.make({
        id: waiting.id,
        version: waiting.updated,
        approve: true,
        note: "ok",
      }),
    );
    const done = await until("completed");
    expect(calls.at(-1)).toBe("qa");
    expect(done.entries.filter((e) => e.kind === "gate")).toHaveLength(1);
    expect(done.entries.filter((e) => e.kind === "result")).toHaveLength(4);
  },
);

it("leaves uncommitted edits intact and requires review", () => {
  const home = crash("partial");
  const { engine, read } = open(home, async () => "unexpected");
  engine.initialize();
  expect(read().status).toBe("interrupted");
  expect(read().entries.at(-1)?.text).toContain("workspace changed");
  expect(readFileSync(join(read().cwd, "partial.txt"), "utf8")).toBe(
    "unfinished",
  );
});

it("never reissues a turn whose permission prompt was pending at process death", () => {
  const home = crash("permission");
  const { engine, read } = open(home, async () => "unexpected");
  expect(read().execution?.approval).toBe(true);
  engine.initialize();
  expect(read().status).toBe("interrupted");
  expect(read().entries.at(-1)?.text).toContain(
    "waiting for input or permission",
  );
});

it("limits repeated continuations across SQLite reopens", async () => {
  const home = crash("agent");
  let count = 0;

  for (let i = 1; i <= 3; i++) {
    const invoked = Promise.withResolvers<void>();

    const app = open(home, async () => {
      count++;
      invoked.resolve();

      return new Promise<string>(() => {});
    });

    app.engine.initialize();
    await invoked.promise;
    expect(app.read().execution?.recoveries).toBe(i);
    app.close();
  }

  const final = open(home, async () => "unexpected");
  final.engine.initialize();
  expect(final.read().status).toBe("interrupted");
  expect(final.read().entries.at(-1)?.text).toContain("limit reached");
  expect(count).toBe(3);
});

it("keeps a disabled factory at a resumable checkpoint without repeating a decision", async () => {
  const home = crash("selected");
  const calls: string[] = [];

  const { engine, read, until } = open(home, async (_r, w) => {
    calls.push(w.id);

    return "done";
  });

  engine.store.setThreadSettings({
    ...engine.store.state().threadSettings,
    recovery: { ...recoveryDefaults, factories: false },
  });
  engine.initialize();
  expect(read().status).toBe("interrupted");

  const action = Action.cases.RetryFactory.make({
    id: read().id,
    version: read().updated,
  });

  engine.act(action);
  expect(() => engine.act(action)).toThrow();
  await until("waiting");
  expect(calls).toEqual(["developer", "reviewer"]);
});

it.each([true, false])(
  "preserves queue order with recovered queue processing set to %s",
  async (queues) => {
    const home = crash("agent");
    const calls: string[] = [];

    const { engine, read, until } = open(home, async (r) => {
      calls.push(r.entries.findLast((e) => e.kind === "request")?.text ?? "");

      return "done";
    });

    engine.store.save({
      ...read(),
      queue: {
        revision: 1,
        paused: false,
        items: [{ id: "next", provider: "codex", model: "", prompt: "Next" }],
      },
    });
    engine.store.setThreadSettings({
      ...engine.store.state().threadSettings,
      recovery: { ...recoveryDefaults, queues },
    });
    engine.initialize();
    const result = await until("completed");
    expect(calls).toEqual(queues ? ["Fix it", "Next"] : ["Fix it"]);
    expect(result.queue?.items.length).toBe(queues ? 0 : 1);
    expect(result.queue?.paused).toBe(!queues);
  },
);

it("waits for a surviving provider and honours Stop across another restart", () => {
  const home = crash("agent");
  let calls = 0;

  const agent = async () => {
    calls++;

    return "unexpected";
  };

  const host = open(home, agent);
  const run = host.read();

  if (!run.execution) throw Error("Missing execution");
  host.engine.store.save({
    ...run,
    execution: { ...run.execution, pid: process.pid },
  });
  host.engine.initialize();
  expect(host.read().execution?.deferred?.checks).toBe(1);
  host.close();
  const next = open(home, agent);
  next.engine.initialize();
  expect(next.read().status).toBe("running");
  next.engine.act(Action.cases.Stop.make({ id: run.id }));
  next.close();
  const last = open(home, agent);
  last.engine.initialize();
  expect(last.read().status).toBe("cancelled");
  expect(calls).toBe(0);
});

it("resumes a deferred agent after the previous process exits", async () => {
  const home = crash("agent");
  const host = open(home, async () => "continued safely");
  const run = host.read();

  if (!run.execution) throw Error("Missing execution");
  host.engine.store.save({
    ...run,
    execution: { ...run.execution, pid: process.pid },
  });
  host.engine.initialize();
  const waiting = host.read();
  expect(waiting.execution?.deferred?.checks).toBe(1);

  if (!waiting.execution) throw Error("Missing execution");
  const { pid: _pid, ...execution } = waiting.execution;
  host.engine.store.save({ ...waiting, execution });
  const result = await host.until("completed");
  expect(result.entries.at(-1)?.text).toBe("continued safely");
  expect(result.execution?.deferred).toBeUndefined();
}, 15000);

it("continues after a committed approval without asking again", async () => {
  const home = crash("approved");
  const calls: string[] = [];

  const host = open(home, async (_run, worker) => {
    calls.push(worker.id);

    return "done";
  });

  host.engine.initialize();
  const run = await host.until("completed");
  expect(calls).toEqual(["qa"]);
  expect(run.entries.filter((e) => e.kind === "answer")).toHaveLength(1);
});

it("rejects manual reuse of a saved decision if its workspace changed", () => {
  const home = crash("selected");
  const host = open(home, async () => "unexpected");
  writeFileSync(join(host.read().cwd, "extra.txt"), "new changes");
  host.engine.initialize();
  const run = host.read();
  expect(run.status).toBe("interrupted");
  expect(() =>
    host.engine.act(
      Action.cases.RetryFactory.make({ id: run.id, version: run.updated }),
    ),
  ).toThrow("workspace changed");
});

it.each([true, false])(
  "limits paired recovery to registered checkouts (registered %s)",
  async (registered) => {
    const host = open(crash("agent"), async () => "done");
    const run = host.read();
    host.engine.store.save({
      ...run,
      paired: { streamCodex: false, steerClaude: false },
    });
    host.engine.initialize(new Set(registered ? [run.project] : []));

    if (registered) await host.until("completed");
    else {
      expect(host.read().status).toBe("interrupted");
      expect(host.read().entries.at(-1)?.text).toContain(
        "no longer registered",
      );
    }
  },
);

it.each(["side", "delegated"])(
  "recovers a %s thread without starting its parent",
  async (kind) => {
    const calls: string[] = [];

    const host = open(crash("agent"), async (r) => {
      calls.push(r.id);

      return "done";
    });

    const run = host.read();
    const parent = "parent";
    host.engine.store.save({
      ...run,
      id: parent,
      status: "completed",
      execution: null,
      updated: 1,
    });

    const child =
      kind === "side"
        ? { sideChat: { parent, start: 0, withParent: false } }
        : { delegation: { parent, isolated: false } };

    host.engine.store.save({ ...run, ...child });
    host.engine.initialize();
    expect((await host.until("completed")).id).toBe(run.id);
    expect(calls).toEqual([run.id]);
  },
);

it("preserves the active goal token when goal recovery is enabled", async () => {
  const token = crypto.randomUUID();

  const host = open(crash("agent"), async (r) => {
    expect(r.goal?.status).toBe("active");
    expect(r.goal?.token).toBe(token);

    return "done";
  });

  const run = host.read();
  host.engine.store.save({
    ...run,
    goal: {
      token,
      turn: run.execution!.request,
      objective: "Fix it",
      status: "active",
      provider: "codex",
      checks: 0,
      tokens: 0,
      seconds: 0,
      lastCheck: "",
    },
  });
  host.engine.store.setThreadSettings({
    ...host.engine.store.state().threadSettings,
    recovery: { ...recoveryDefaults, goals: true },
  });
  host.engine.initialize();
  expect((await host.until("completed")).goal?.token).toBe(token);
});
