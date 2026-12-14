// A separate process dies at an exact committed boundary. No shutdown handlers run.
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer, Scope } from "effect";
import { openStore } from "../server/adapters/sqlite.ts";
import { inspect } from "../server/adapters/workspace.ts";
import {
  Engine,
  Storage,
  Projects,
  Workers,
  GitHub,
  Runner,
} from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
import { Action } from "../shared/contracts.ts";
import { initExample } from "./example.ts";

const [, , home, boundary] = process.argv;
const store = openStore(home, ["codex"]);

const adapters = localAdapters(
  home,
  new Map(),
  async (
    run,
    worker,
    instruction,
    _signal,
    _progress,
    _target,
    _paths,
    _threads,
    control,
  ) => {
    appendFileSync(join(home, "calls"), worker.id + "\n");

    if (boundary === "permission") {
      control?.permission?.(
        {
          title: "Write file",
          details: "mkdir a",
          reason: "change",
          scope: "once",
          session: false,
        },
        () => {},
      );
      process.kill(process.pid, "SIGKILL");
    }

    if (boundary === "agent") process.kill(process.pid, "SIGKILL");

    if (boundary === "partial") {
      writeFileSync(join(run.cwd, "partial.txt"), "unfinished");
      process.kill(process.pid, "SIGKILL");
    }

    if (instruction.includes("continuation after")) return "continued";

    return worker.role === "foreman" ? "[1]" : "report";
  },
);

const layer = Engine.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      Layer.succeed(Storage, store),
      Layer.succeed(Projects, adapters.files),
      Layer.succeed(Workers, adapters.workers),
      Layer.succeed(GitHub, adapters.github),
      Layer.succeed(Runner, adapters.runner),
    ),
  ),
);

const engine = Effect.runSync(
  Effect.flatMap(
    Layer.buildWithScope(layer, Effect.runSync(Scope.make())),
    (context) => Effect.provide(Engine, context),
  ),
);

const dir = initExample(home);
const path = join(dir, "factory/factory.yaml");

writeFileSync(
  path,
  readFileSync(path, "utf8").replace(
    "to: fix",
    "to: [{stage: fix, when: reproduced}, {stage: end, when: done}]",
  ),
);

const p = inspect("fixture", dir, true);

store.put(p);

engine.initialize();

store.subscribe(() => {
  const run = store.state().runs[0];

  if (
    boundary === run?.execution?.phase + "-receipt" &&
    run?.execution?.receipt
  )
    process.kill(process.pid, "SIGKILL");

  if (boundary === "approved" && run?.status === "waiting") {
    queueMicrotask(() =>
      engine.act(
        Action.cases.Answer.make({
          id: run.id,
          version: run.updated,
          approve: true,
          note: "already approved",
        }),
      ),
    );
  }

  if (run?.execution?.phase === boundary) process.kill(process.pid, "SIGKILL");
});

engine.act(
  Action.cases.Start.make({
    project: p.id,
    revision: p.revision,
    prompt: "Fix it",
    model: "",
    provider: "codex",
    permission: boundary === "permission" ? "supervised" : "standard",
    direct: ["agent", "partial", "permission"].includes(boundary),
    from: "",
  }),
);
