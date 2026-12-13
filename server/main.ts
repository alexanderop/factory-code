import { Effect, Config } from "effect";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { defaultHome } from "./store.ts";
import { listener } from "./http.ts";
import { Engine } from "./engine.ts";

// Keep runner credentials out of child processes and the renderer.
const tokens = new Map<string, string>();
for (const [key, value] of Object.entries(process.env)) {
  if (key.startsWith("FACTORY_CODE_TOKEN_") && value) {
    tokens.set(key, value);
    delete process.env[key];
  }
}
process.env.FACTORY_CODE_PORT ??= process.env.FOUNDRY_PORT || "4547";
const serve = Effect.gen(function* () {
  const port = yield* Config.Int("FACTORY_CODE_PORT").pipe(
    Config.withDefault(4547),
  );
  const engine = yield* Engine;
  const server = listener(engine);
  yield* Effect.acquireRelease(
    Effect.tryPromise(
      () =>
        new Promise<void>((ok, fail) => {
          server.once("error", fail);
          server.listen(port, "127.0.0.1", ok);
        }),
    ),
    () =>
      Effect.sync(() => {
        server.close();
        server.closeAllConnections();
      }),
  );
  engine.initialize();
  if (process.send) {
    const paths = () => {
      const state = engine.store.state();
      process.send?.([
        ...state.projects.map((p) => [p.id, p.path]),
        ...state.runs.map((r) => [r.id, r.cwd]),
      ]);
    };
    engine.store.subscribers.add(paths);
    paths();
    process.once("disconnect", () => process.kill(process.pid, "SIGTERM"));
  }
  const address = server.address();
  if (address && typeof address !== "string")
    console.log("Factory Code ready at http://127.0.0.1:" + address.port);
  yield* Effect.callback<void>((resume) => {
    const stop = () => resume(Effect.void);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
});
const home = resolve(
  process.env.FACTORY_CODE_HOME ||
    process.env.FOUNDRY_HOME ||
    defaultHome(homedir()),
);
await Effect.runPromise(
  Effect.scoped(serve.pipe(Effect.provide(Engine.layer(home, tokens)))),
);
