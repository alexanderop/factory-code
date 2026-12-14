import { Effect, Predicate, Config, Schema, Redacted } from "effect";
import { uploads } from "./adapters/uploads.ts";
import { runnerHost } from "./adapters/http/runner.ts";
import { Engine } from "./application.ts";
import { engineLayer } from "./engine.ts";
import { join } from "node:path";
import { homedir } from "node:os";

const home =
  process.env.FACTORY_CODE_RUNNER_HOME ||
  join(homedir(), ".factory-code-runner");

const run = Effect.gen(function* () {
  const port = yield* Config.Int("FACTORY_CODE_RUNNER_PORT").pipe(
    Config.withDefault(4548),
  );

  const token = yield* Config.Redacted("FACTORY_CODE_RUNNER_TOKEN");
  const paths = yield* Config.String("FACTORY_CODE_RUNNER_PROJECTS");

  const projects = yield* Schema.decodeUnknownEffect(
    Schema.Record(Schema.String, Schema.String),
  )(JSON.parse(paths));

  const bedrock = yield* Config.String("CLAUDE_CODE_USE_BEDROCK").pipe(
    Config.withDefault("0"),
  );

  delete process.env.FACTORY_CODE_RUNNER_TOKEN;
  delete process.env.FACTORY_CODE_INBOX_TOKEN;
  const engine = yield* Engine;

  const host = runnerHost(
    engine,
    projects,
    Redacted.value(token),
    bedrock === "1",
    uploads(home),
    process.env.FACTORY_CODE_RUNNER_ALLOW_FULL_ACCESS === "1",
    process.env.FACTORY_CODE_RUNNER_TERMINAL === "1",
    home,
    process.env.FACTORY_CODE_RUNNER_WORKSPACE === "1",
  );

  yield* Effect.acquireRelease(
    Effect.tryPromise(
      () =>
        new Promise<void>((ok, fail) => {
          host.once("error", fail);
          host.listen(port, "127.0.0.1", ok);
        }),
    ),
    () =>
      Effect.sync(() => {
        host.shutdownTerminals();
        host.close();
        host.closeAllConnections();
      }),
  );
  engine.initialize(host.registered);
  const address = host.address();

  if (address && !Predicate.isString(address))
    console.log("Runner listening at http://127.0.0.1:" + address.port);
  yield* Effect.callback<void>((resume) => {
    const stop = () => resume(Effect.void);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
});

await Effect.runPromise(
  Effect.scoped(run.pipe(Effect.provide(engineLayer(home)))),
);
