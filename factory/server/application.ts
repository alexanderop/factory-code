import { Context, Effect, Layer, type Scope } from "effect";
import type {
  Store,
  ProjectFiles,
  Execution,
  GitHubApi,
  RunnerClient,
} from "./ports.ts";
import { cloudRunner } from "./features/cloud/service.ts";
import { remoteRunner } from "./features/runner/service.ts";
import { runService } from "./features/runs/service.ts";

export interface Dependencies {
  readonly store: Store;
  readonly files: ProjectFiles;
  readonly workers: Execution;
  readonly github: GitHubApi;
  readonly runner: RunnerClient;
}

export function makeEngine(
  { store, files, workers, github, runner }: Dependencies,
  scope: Scope.Scope,
) {
  const cloud = cloudRunner(store, scope, github, files.inspect);

  const remote = remoteRunner(
    store,
    scope,
    runner,
    files.inspect,
    files.verifyUploads,
  );

  return runService(store, scope, files, workers, cloud, remote, github);
}

export class Storage extends Context.Service<Storage, Store>()(
  "factory/Storage",
) {}

export class Projects extends Context.Service<Projects, ProjectFiles>()(
  "factory/Projects",
) {}

export class Workers extends Context.Service<Workers, Execution>()(
  "factory/Workers",
) {}

export class GitHub extends Context.Service<GitHub, GitHubApi>()(
  "factory/GitHub",
) {}

export class Runner extends Context.Service<Runner, RunnerClient>()(
  "factory/Runner",
) {}

export class Engine extends Context.Service<
  Engine,
  ReturnType<typeof makeEngine>
>()("factory/Engine") {
  static readonly layer = Layer.effect(
    Engine,
    Effect.gen(function* () {
      const ports = {
        store: yield* Storage,
        files: yield* Projects,
        workers: yield* Workers,
        github: yield* GitHub,
        runner: yield* Runner,
      };

      return Engine.of(makeEngine(ports, yield* Effect.scope));
    }),
  );
}
