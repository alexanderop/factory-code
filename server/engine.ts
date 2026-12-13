import { Effect, Layer } from "effect";
import { openStore } from "./adapters/sqlite.ts";
import { github } from "./adapters/github.ts";
import { agent, demo, installed } from "./adapters/agents/cli.ts";
import {
  changes,
  resolvePath,
  inspect,
  checkout,
  initExample,
} from "./adapters/workspace.ts";
import {
  createGlobal,
  effective,
  writeInstructions,
} from "./adapters/projects/defaults.ts";
import { editFactory } from "./adapters/projects/studio.ts";
import { runnerClient } from "./adapters/runner-client.ts";
import {
  Engine,
  Storage,
  Projects,
  Workers,
  GitHub,
  Runner,
  type Dependencies,
} from "./application.ts";
import type { Agent } from "./ports.ts";

export function localAdapters(
  home: string,
  tokens: ReadonlyMap<string, string>,
  invoke: Agent = agent,
): Omit<Dependencies, "store"> {
  return {
    files: {
      inspect,
      resolvePath,
      createGlobal,
      writeInstructions,
      editFactory,
      effective,
      checkout: (project, id) => checkout(home, project, id),
      example: () => initExample(home),
    },
    workers: { invoke, demo, changes },
    github,
    runner: runnerClient(tokens),
  };
}

export function engineLayer(
  home: string,
  tokens: ReadonlyMap<string, string> = new Map(),
) {
  const adapters = localAdapters(home, tokens);

  const storage = Layer.effect(
    Storage,
    Effect.acquireRelease(
      Effect.sync(() => openStore(home, installed())),
      (store) => Effect.sync(() => store.close()),
    ),
  );

  return Engine.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        storage,
        Layer.succeed(Projects, adapters.files),
        Layer.succeed(Workers, adapters.workers),
        Layer.succeed(GitHub, adapters.github),
        Layer.succeed(Runner, adapters.runner),
      ),
    ),
  );
}
