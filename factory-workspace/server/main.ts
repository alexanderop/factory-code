import { triggerInbox } from "./adapters/triggerInbox.ts";
import { awsHost } from "./adapters/aws/host.ts";
import { terminalSockets } from "./adapters/http/terminals.ts";
import { terminals } from "./adapters/terminal.ts";
import { pullDiscovery } from "./adapters/pullDiscovery.ts";
import { Effect, Predicate, Config, Schedule } from "effect";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { defaultHome } from "./adapters/sqlite.ts";
import { uploads } from "./adapters/uploads.ts";
import { listener } from "./adapters/http/workspace.ts";
import { browserHost } from "./adapters/browser/host.ts";
import { agentWithBrowser } from "./adapters/agents/cli.ts";
import { Engine, type Dependencies } from "./application.ts";
import { engineLayer } from "./engine.ts";

// Keep runner credentials out of child processes and the renderer.
const tokens = new Map<string, string>();

const inbox = process.env.FACTORY_CODE_INBOX_URL
  ? triggerInbox(
      process.env.FACTORY_CODE_INBOX_URL,
      process.env.FACTORY_CODE_INBOX_TOKEN ?? "",
      process.env.FACTORY_CODE_INBOX_JOB ?? "",
    )
  : undefined;

delete process.env.FACTORY_CODE_INBOX_TOKEN;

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
  const shells = terminals(engine.store);
  const triage = engine.triage(shells.hasShell);

  const server = listener(
    engine,
    browsers,
    uploads(home),
    shells,
    home,
    tokens,
    aws,
  );

  const disconnect = terminalSockets(server, shells, {
    store: engine.store,
    tokens,
  });

  yield* Effect.acquireRelease(
    Effect.tryPromise(
      () =>
        new Promise<void>((ok, fail) => {
          server.once("error", fail);
          server.listen(port, "127.0.0.1", ok);
        }),
    ),
    () =>
      Effect.promise(async () => {
        disconnect();
        server.close();
        server.closeAllConnections();
        await browsers.close();
      }),
  );
  const address = server.address();

  if (address && !Predicate.isString(address)) {
    const origin = "http://127.0.0.1:" + address.port;
    browsers.start(origin);
    aws?.start(origin);
  }

  engine.initialize();

  if (inbox) yield* Effect.forkScoped(inbox(engine.daily));
  yield* Effect.forkIn(
    Effect.try(() => engine.daily.tick((id) => shells.hasShell(id, true))).pipe(
      Effect.catch(() => Effect.void),
      Effect.repeat({ schedule: Schedule.spaced("15 seconds") }),
    ),
    yield* Effect.scope,
  );
  yield* Effect.forkIn(
    Effect.sync(triage.tick).pipe(
      Effect.repeat({ schedule: Schedule.spaced("5 seconds") }),
    ),
    yield* Effect.scope,
  );
  yield* Effect.forkIn(
    Effect.tryPromise(triage.checkPulls).pipe(
      Effect.catch(() => Effect.void),
      Effect.repeat({ schedule: Schedule.spaced("2 minutes") }),
    ),
    yield* Effect.scope,
  );
  yield* Effect.forkIn(
    Effect.tryPromise(engine.checkWatches).pipe(
      Effect.catch(() => Effect.void),
      Effect.repeat({ schedule: Schedule.spaced("5 seconds") }),
    ),
    yield* Effect.scope,
  );
  yield* Effect.forkIn(
    pullDiscovery(engine.store).pipe(
      Effect.repeat({ schedule: Schedule.spaced("2 minutes") }),
    ),
    yield* Effect.scope,
  );

  if (process.send) {
    const paths = () => {
      const state = engine.store.state();
      process.send?.({
        background: !!state.threadSettings.background,
        dirs: [
          ...state.projects.map((p) => [p.id, p.path]),
          ...state.runs.map((r) => [r.id, r.cwd]),
        ],
      });
    };

    yield* Effect.acquireRelease(
      Effect.sync(() => engine.store.subscribe(paths)),
      (unsubscribe) => Effect.sync(unsubscribe),
    );
    paths();
    process.once("disconnect", () => process.kill(process.pid, "SIGTERM"));
  }

  if (address && !Predicate.isString(address))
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

const browsers = browserHost(home);
const aws = process.env.FACTORY_CODE_PARENT ? undefined : awsHost();

export async function runServer(demo?: Dependencies["workers"]["demo"]) {
  await Effect.runPromise(
    Effect.scoped(
      serve.pipe(
        Effect.provide(
          engineLayer(
            home,
            tokens,
            agentWithBrowser(browsers.grant, aws?.grant),
            demo,
          ),
        ),
      ),
    ),
  );
}

if (import.meta.main) await runServer();
