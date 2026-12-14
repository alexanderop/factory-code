import { Effect, Exit, Scope } from "effect";
import { afterEach, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/adapters/sqlite.ts";
import { makeEngine } from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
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

it.each(["result", "selected", "gate"])(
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
