import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as Path from "effect/Path";
import * as Scope from "effect/Scope";
import type { ChildProcessSpawner } from "effect/process";
import { enabledPlugins, encodeServices } from "./local.ts";

type ServiceFailure = { readonly _tag: string; readonly message: string };

export interface LocalService {
  readonly id: string;
  readonly name: string;
  readonly start: (
    parent: string,
    home: string,
  ) => Effect.Effect<
    { readonly origin: string; readonly exit: Effect.Effect<number, ServiceFailure> },
    ServiceFailure,
    Path.Path | Scope.Scope | ChildProcessSpawner.ChildProcessSpawner
  >;
}

export const startServices = Effect.fn("Plugins.startServices")(function* (
  services: readonly LocalService[],
  parent: string,
  home: string,
  disabled: string | undefined,
) {
  const endpoints: Record<string, string> = {};
  for (const service of enabledPlugins(services, disabled)) {
    const scope = yield* Scope.fork(yield* Scope.Scope);
    const running = yield* service.start(parent, home).pipe(
      Scope.provide(scope),
      Effect.catch((error) =>
        Scope.close(scope, Exit.fail(error)).pipe(
          Effect.andThen(
            Effect.logWarning(`[plugins] ${service.name} unavailable: ${error.message}`),
          ),
        ),
      ),
    );
    if (!running) continue;
    endpoints[service.id] = running.origin;
    yield* running.exit.pipe(
      Effect.flatMap((code) =>
        Effect.logWarning(`[plugins] ${service.name} exited (${code}). Restart to reconnect.`),
      ),
      Effect.catch((error) => Effect.logWarning(`[plugins] ${service.name}: ${error.message}`)),
      Effect.onExit((exit) => Scope.close(scope, exit)),
      Effect.forkScoped,
    );
  }
  return yield* encodeServices({ parent, services: endpoints });
});
