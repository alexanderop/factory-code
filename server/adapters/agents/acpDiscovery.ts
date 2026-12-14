import { Cache, Data, Effect, Exit } from "effect";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { providerName } from "../../../shared/contracts.ts";
import {
  checkModel,
  type AcpLookup,
  type Discovery,
} from "../../../shared/models.ts";
import { accountId, agentEnvironment } from "../accounts.ts";
import { AcpDiagnostic } from "./acpClient.ts";
import { acpCommand, probeAcp } from "./acp.ts";
import { acpModels, openCodeModels } from "./acpOptions.ts";

class Lookup extends Data.Class<
  AcpLookup & { home: string; account: string; launch: string }
> {}

const probe = Effect.fn("Acp.discover")(function* ({
  provider,
  model,
}: Lookup) {
  const command = yield* Effect.try(() => acpCommand(provider));

  if (!command) return [];

  // A probe never opens the checkout or loads project-specific agent hooks.
  return yield* Effect.acquireUseRelease(
    Effect.try(() => mkdtempSync(join(tmpdir(), "factory-models-"))),
    (cwd) =>
      Effect.gen(function* () {
        if (provider === "opencode" && !model) {
          const models = yield* Effect.tryPromise(
            (signal) =>
              new Promise<string>((resolve, reject) => {
                const child = execFile(
                  command.cli,
                  ["models"],
                  {
                    cwd,
                    env: agentEnvironment(),
                    timeout: 8000,
                    signal,
                    maxBuffer: 2_000_000,
                    encoding: "utf8",
                  },
                  (error, stdout) => (error ? reject(error) : resolve(stdout)),
                );

                child.stdin?.end();
              }),
          ).pipe(
            Effect.map(openCodeModels),
            Effect.catch(() => Effect.succeed([])),
          );

          if (models.length) return models;
        }

        const data = yield* Effect.tryPromise((signal) =>
          probeAcp(command, cwd, model, signal),
        );

        return acpModels(provider, data);
      }),
    (cwd) =>
      Effect.sync(() =>
        rmSync(cwd, { force: true, recursive: true, maxRetries: 2 }),
      ),
  );
});

const catalogs = Effect.runSync(
  Cache.makeWith(probe, {
    capacity: 128,
    timeToLive: (exit) =>
      Exit.isFailure(exit) || !exit.value.length
        ? 0
        : exit.value.length === 1
          ? "30 seconds"
          : "15 minutes",
  }),
);

export async function discoverAcp(
  providers: readonly string[],
  lookup: AcpLookup,
  refresh: boolean,
  home = "",
): Promise<Discovery> {
  const { provider, model } = lookup;
  checkModel(model);
  const title = providerName(provider);

  const failure = (warning: string): Discovery => ({
    models: [],
    warnings: [title + " · " + warning],
    refresh,
  });

  if (!providers.includes(provider))
    return failure("CLI unavailable on this machine.");
  const env = agentEnvironment();

  const key = new Lookup({
    ...lookup,
    home,
    account: accountId(),
    launch: JSON.stringify([
      env.PATH,
      env.FACTORY_CODE_ACP,
      env.FACTORY_CODE_ACP_ARGS,
    ]),
  });

  return Effect.runPromise(
    Effect.gen(function* () {
      if (refresh) {
        // A provider refresh after sign-in also expires its per-model effort probes.
        for (const cached of yield* Cache.keys(catalogs)) {
          if (cached.provider === provider && cached.home === home)
            yield* Cache.invalidate(catalogs, cached);
        }
      }

      const models = yield* Cache.get(catalogs, key);

      return models.length
        ? { models, warnings: [], refresh }
        : failure("No models advertised. Use the default or enter a model ID.");
    }).pipe(
      Effect.catch((error) =>
        Effect.succeed(
          failure(
            error.cause instanceof AcpDiagnostic
              ? error.cause.message
              : "Could not read models. Check CLI installation and sign-in.",
          ),
        ),
      ),
    ),
  );
}
