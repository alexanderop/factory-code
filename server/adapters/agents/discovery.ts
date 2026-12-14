import type { Reading } from "../../../shared/usage.ts";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { Effect, Schema as S } from "effect";
import {
  checkModel,
  levels,
  type Discovery,
  type DiscoveredModel,
} from "../../../shared/models.ts";

const catalog = S.Struct({ models: S.Array(S.Unknown) });

const metadata = S.Struct({
  slug: S.String,
  display_name: S.optionalKey(S.String),
  visibility: S.String,
  supported_reasoning_levels: S.Array(S.Struct({ effort: S.String })),
  default_reasoning_level: S.optionalKey(S.NullOr(S.String)),
  context_window: S.optionalKey(S.NullOr(S.Int)),
});

function valid(model: string) {
  try {
    checkModel(model);

    return !!model;
  } catch {
    return false;
  }
}

// The raw CLI response can include prompt and tool definitions. Project only
// model metadata into the workspace and ignore hidden or unfamiliar entries.
export function codexModels(text: string): DiscoveredModel[] {
  const raw: unknown = JSON.parse(text);
  const items = S.decodeUnknownSync(catalog)(raw);
  const models = new Map<string, DiscoveredModel>();

  for (const row of items.models) {
    if (
      !S.is(metadata)(row) ||
      row.visibility !== "list" ||
      !valid(row.slug) ||
      models.has(row.slug)
    )
      continue;

    const allowed = levels("codex").filter((level) =>
      row.supported_reasoning_levels.some((item) => item.effort === level),
    );

    const preferred =
      allowed.find((level) => level === row.default_reasoning_level) ?? "";

    const label = row.display_name?.trim().slice(0, 100);
    models.set(row.slug, {
      provider: "codex",
      model: row.slug,
      name: label && !/\p{C}/u.test(label) ? label : "",
      levels: allowed,
      preferred,
      context: Math.max(0, row.context_window ?? 0),
    });

    if (models.size === 200) break;
  }

  return [...models.values()];
}

export function claudeModels(help: string): DiscoveredModel[] {
  const block = (flag: string) =>
    help.split("--" + flag + " <")[1]?.split(/\n\s*-/)[0] ?? "";

  const allowed = levels("claude-code").filter((e) =>
    new RegExp("\\b" + e + "\\b").test(block("effort")),
  );

  const aliases = new Set(
    Array.from(
      block("model").matchAll(/['"]([a-z][a-z0-9-]{0,40})['"]/g),
      (m) => m[1],
    ),
  );

  return [...aliases].slice(0, 32).map((model) => ({
    provider: "claude-code",
    model,
    name: model[0].toUpperCase() + model.slice(1),
    levels: allowed,
    preferred: "",
    context: 0,
  }));
}

function read(cli: string, args: string[]) {
  return Effect.tryPromise(
    (signal) =>
      new Promise<string>((resolve, reject) => {
        const child = execFile(
          cli,
          args,
          {
            cwd: homedir(),
            timeout: 12000,
            maxBuffer: 8 * 1024 * 1024,
            signal,
            encoding: "utf8",
          },
          (error, stdout) => {
            if (error) reject(error);
            else resolve(stdout);
          },
        );

        child.stdin?.end();
      }),
  );
}

// Use only locally discovered capacities. A paired desktop's model catalog
// may refer to a different provider account or CLI installation.
const windows = new Map<string, number>();

export function modelWindow(
  provider: string,
  model: string,
  readings: readonly Reading[] = [],
) {
  const known = windows.get(provider + "/" + model);

  for (let i = readings.length - 1; i >= 0; i--) {
    const reading = readings[i];

    if (reading.provider !== provider) continue;

    const exact = model
      ? reading.models.find((row) => row.model === model)
      : undefined;

    const prior =
      exact ??
      (reading.selectedModel === model && reading.models.length === 1
        ? reading.models[0]
        : undefined);

    if (prior?.contextWindow)
      return Math.min(known ?? Infinity, prior.contextWindow);
  }

  return known ?? 128_000;
}

export async function discover(
  providers: readonly string[],
  refresh: boolean,
): Promise<Discovery> {
  const lookups = [
    {
      id: "codex",
      title: "Codex",
      query: read(
        "codex",
        refresh ? ["debug", "models"] : ["debug", "models", "--bundled"],
      ),
      parse: codexModels,
    },
    {
      id: "claude-code",
      title: "Claude Code",
      query: read("claude", ["--help"]),
      parse: claudeModels,
    },
  ].filter((p) => providers.includes(p.id));

  const results = await Effect.runPromise(
    Effect.forEach(
      lookups,
      ({ query, title, parse }) =>
        query.pipe(
          Effect.flatMap((text) => Effect.try(() => parse(text))),
          Effect.map((models) => ({
            models,
            warning: models.length
              ? ""
              : title + " returned no recognized models.",
          })),
          Effect.catch(() =>
            Effect.succeed({
              models: [],
              warning:
                "Could not read " +
                title +
                " models. Check the CLI version and try again.",
            }),
          ),
        ),
      { concurrency: 2 },
    ),
  );

  const models = results.flatMap((r) => r.models);
  windows.clear();

  for (const item of models)
    if (item.context > 0)
      windows.set(item.provider + "/" + item.model, item.context);

  return {
    models,
    warnings: results.map((r) => r.warning).filter(Boolean),
    refresh,
  };
}
