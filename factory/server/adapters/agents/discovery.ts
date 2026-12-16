import { discoverAcp } from "./acpDiscovery.ts";
import { agentEnvironment, withAccount, accountId } from "../accounts.ts";
import {
  skillName,
  describeSkill,
  type Skill,
} from "../../../shared/skills.ts";
import type { Reading } from "../../../shared/usage.ts";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { Effect, Schema as S } from "effect";
import {
  checkModel,
  levels,
  type AcpLookup,
  type Discovery,
  type DiscoveredModel,
} from "../../../shared/models.ts";

const catalog = S.Struct({ models: S.Array(S.Unknown) });

const isFastTier = S.is(S.Struct({ id: S.Literals(["priority", "fast"]) }));

const metadata = S.Struct({
  slug: S.String,
  display_name: S.optionalKey(S.String),
  visibility: S.String,
  supported_reasoning_levels: S.Array(S.Struct({ effort: S.String })),
  default_reasoning_level: S.optionalKey(S.NullOr(S.String)),
  service_tiers: S.optionalKey(S.Unknown),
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

    const speed =
      Array.isArray(row.service_tiers) && row.service_tiers.some(isFastTier)
        ? { fast: true }
        : {};

    models.set(row.slug, {
      provider: "codex",
      model: row.slug,
      name: label && !/\p{C}/u.test(label) ? label : "",
      levels: allowed,
      preferred,
      ...speed,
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

const initialized = S.is(
  S.Struct({
    type: S.Literal("control_response"),
    response: S.Struct({
      subtype: S.Literal("success"),
      request_id: S.String,
      response: S.Struct({
        models: S.Array(
          S.Struct({
            value: S.String,
            displayName: S.optionalKey(S.String),
            supportsEffort: S.optionalKey(S.Boolean),
            supportedEffortLevels: S.optionalKey(S.Array(S.String)),
          }),
        ),
        commands: S.optionalKey(
          S.Array(
            S.Struct({ name: S.String, description: S.optionalKey(S.String) }),
          ),
        ),
      }),
    }),
  }),
);

const commands = new Map<string, Skill[]>();

const probes = new Map<string, Promise<void>>();

export function ensureCommands() {
  const key = accountId();

  if (commands.has(key)) return;
  const pending = probes.get(key);

  if (pending) return pending;

  const probe = discover(["claude-code"], false)
    .then(() => {
      if (!commands.has(key)) commands.set(key, []);
    })
    .finally(() => probes.delete(key));

  probes.set(key, probe);

  return probe;
}

export function accountCommands() {
  return commands.get(accountId()) ?? [];
}

export function capabilities(
  text: string,
  id: string,
  defaults: DiscoveredModel[],
) {
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const frame: unknown = JSON.parse(line);

    if (!initialized(frame) || frame.response.request_id !== id) continue;
    const { models, commands: items } = frame.response.response;
    const result: DiscoveredModel[] = [];

    for (const model of models.slice(0, 200)) {
      if (
        !valid(model.value) ||
        result.some((item) => item.model === model.value)
      )
        continue;

      const supported =
        model.supportedEffortLevels ?? defaults[0]?.levels ?? [];

      result.push({
        model: model.value,
        provider: "claude-code",
        name: describeSkill(model.displayName ?? model.value),
        levels:
          model.supportsEffort === false
            ? []
            : levels("claude-code").filter((l) => supported.includes(l)),
        preferred: "",
        context: 0,
      });
    }

    commands.set(
      accountId(),
      (items ?? []).slice(0, 300).flatMap((c) =>
        skillName.test(c.name)
          ? [
              {
                name: c.name,
                description: describeSkill(c.description ?? ""),
                manual: true,
                scope: "system" as const,
              },
            ]
          : [],
      ),
    );

    return result;
  }

  return [];
}

function read(cli: string, args: string[], home?: string, input = "") {
  return Effect.tryPromise(
    (signal) =>
      new Promise<string>((resolve, reject) => {
        const env = home
          ? withAccount(
              home,
              cli === "claude" ? "claude-code" : "codex",
              agentEnvironment,
            )
          : agentEnvironment();

        const cwd = mkdtempSync(join(tmpdir(), "factory-models-"));

        const child = execFile(
          cli,
          args,
          {
            cwd,
            env,
            timeout: 12000,
            maxBuffer: 8 * 1024 * 1024,
            signal,
            encoding: "utf8",
          },
          (error, stdout) => {
            try {
              rmSync(cwd, { force: true, recursive: true, maxRetries: 2 });
            } catch (cause) {
              reject(cause);

              return;
            }

            if (error) reject(error);
            else resolve(stdout);
          },
        );

        child.stdin?.on("error", () => undefined);
        child.stdin?.end(input);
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
  home?: string,
  acp?: AcpLookup,
): Promise<Discovery> {
  if (acp) return discoverAcp(providers, acp, refresh, home);

  const lookups = [
    {
      id: "codex",
      title: "Codex",
      query: read(
        "codex",
        refresh ? ["debug", "models"] : ["debug", "models", "--bundled"],
        home,
      ),
      parse: codexModels,
    },
    {
      id: "claude-code",
      title: "Claude Code",
      query: read("claude", ["--help"], home),
      parse: claudeModels,
    },
  ].filter((p) => providers.includes(p.id));

  let accountClaude = false;

  const results = await Effect.runPromise(
    Effect.forEach(
      lookups,
      ({ query, title, parse }) =>
        query.pipe(
          Effect.flatMap((text) =>
            Effect.gen(function* () {
              const defaults = yield* Effect.try(() => parse(text));

              if (
                title !== "Claude Code" ||
                !text.includes("--input-format") ||
                !text.includes("stream-json")
              )
                return defaults;
              const id = crypto.randomUUID();

              const input =
                JSON.stringify({
                  type: "control_request",
                  request_id: id,
                  request: { subtype: "initialize", hooks: {} },
                }) + "\n";

              const models = yield* read(
                "claude",
                [
                  "-p",
                  "--input-format",
                  "stream-json",
                  "--output-format",
                  "stream-json",
                  "--verbose",
                  "--no-session-persistence",
                  "--strict-mcp-config",
                  "--mcp-config",
                  '{"mcpServers":{}}',
                ],
                home,
                input,
              ).pipe(
                Effect.flatMap((raw) =>
                  Effect.try(() =>
                    home
                      ? withAccount(home, "claude-code", () =>
                          capabilities(raw, id, defaults),
                        )
                      : capabilities(raw, id, defaults),
                  ),
                ),
                Effect.catch(() => Effect.succeed([])),
              );

              if (!models.length) return defaults;
              accountClaude = true;

              return models;
            }),
          ),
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

  for (const key of windows.keys())
    if (providers.some((provider) => key.startsWith(provider + "/")))
      windows.delete(key);

  for (const item of models)
    if (item.context > 0)
      windows.set(item.provider + "/" + item.model, item.context);

  return {
    models,
    ...(accountClaude ? { accountClaude } : undefined),
    warnings: results.map((r) => r.warning).filter(Boolean),
    refresh,
  };
}
