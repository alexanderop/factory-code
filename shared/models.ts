import { Schema as S } from "effect";

export const LocalProvider = S.Literals(["codex", "claude-code"]);

export const AcpProvider = S.Literals(["acp", "opencode", "gemini", "copilot"]);

export type AcpProvider = typeof AcpProvider.Type;

export const AgentProvider = S.Literals([
  ...LocalProvider.literals,
  ...AcpProvider.literals,
]);

export const isAcpProvider = S.is(AcpProvider);

export const Effort = S.Literals([
  "",
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "persistent",
]);

export type Effort = typeof Effort.Type;

export function levels(provider: string): readonly Effort[] {
  if (provider === "claude-code")
    return ["low", "medium", "high", "xhigh", "max"];

  if (provider === "codex") return Effort.literals.slice(1);

  return [];
}

export function effortLabel(level: Effort) {
  if (!level) return "CLI default";

  if (level === "xhigh") return "Extra high";

  return level[0].toUpperCase() + level.slice(1);
}

// An empty selection leaves the CLI configuration alone. "default" explicitly
// restores standard speed after a priority turn on a continuing session.
export const Speed = S.Literals(["", "priority", "default"]);

export type Speed = typeof Speed.Type;

export const ModelChoice = S.Struct({
  provider: LocalProvider,
  model: S.String,
  effort: S.optionalKey(Effort),
  speed: S.optionalKey(Speed),
});

export type ModelChoice = typeof ModelChoice.Type;

// Only native model choices can be compared or saved as project defaults.
export const AgentChoice = S.Struct({
  ...ModelChoice.fields,
  provider: AgentProvider,
});

export type AgentChoice = typeof AgentChoice.Type;

export const NamedModel = S.Struct({
  provider: LocalProvider,
  model: S.String,
  name: S.String,
});

export type NamedModel = typeof NamedModel.Type;

export const ModelSettings = S.Struct({
  nativeSessions: S.optionalKey(S.Boolean),
  steerClaude: S.optionalKey(S.Boolean),
  streamCodex: S.optionalKey(S.Boolean),
  revision: S.Int,
  custom: S.Array(NamedModel),
  favorites: S.optionalKey(S.Array(AgentChoice)),
  defaults: S.Array(S.Struct({ ...ModelChoice.fields, project: S.String })),
});

export type ModelSettings = typeof ModelSettings.Type;

export const emptyModels: ModelSettings = {
  revision: 0,
  custom: [],
  defaults: [],
};

export const ModelChange = S.TaggedUnion({
  NativeSessions: { enabled: S.Boolean },
  ClaudeInput: { enabled: S.Boolean },
  Streaming: { enabled: S.Boolean },
  Save: NamedModel.fields,
  Favorite: { choice: AgentChoice, favorite: S.Boolean },
  Delete: ModelChoice.fields,
  Default: { project: S.String, choice: S.NullOr(ModelChoice) },
});

export type ModelChange = typeof ModelChange.Type;

export const BatchResult = S.Struct({
  ids: S.Array(S.String),
  error: S.String,
});

export type BatchResult = typeof BatchResult.Type;

export function sameChoice(left: AgentChoice, right: AgentChoice) {
  return left.provider === right.provider && left.model === right.model;
}

export function modelKey(choice: AgentChoice) {
  return choice.provider + "/" + choice.model;
}

export const validModelId = (model: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,99}$/.test(model);

export function checkModel(model: string) {
  if (model && !validModelId(model)) throw Error("Invalid model name.");
}

type ModelOptions = { effort?: Effort; speed?: Speed };

export function checkChoice(
  choice: ModelOptions & { provider: string; model: string },
) {
  checkModel(choice.model);

  if (choice.speed && choice.provider !== "codex")
    throw Error("Speed overrides require Codex.");

  if (!choice.effort) return;

  if (
    !isAcpProvider(choice.provider) &&
    !levels(choice.provider).includes(choice.effort)
  )
    throw Error("Unsupported reasoning effort for this provider.");
}

export function modelOptions(effort?: Effort, speed?: Speed) {
  const options: ModelOptions = {};

  if (effort) options.effort = effort;

  if (speed) options.speed = speed;

  return options;
}

export const AcpLookup = S.Struct({
  provider: AcpProvider,
  model: S.String,
});

export type AcpLookup = typeof AcpLookup.Type;

export const DiscoveryRequest = S.Struct({
  acp: S.optionalKey(AcpLookup),
  refresh: S.Boolean,
  environment: S.optionalKey(S.String),
  project: S.optionalKey(S.String),
});

export const DiscoveredModel = S.Struct({
  provider: AgentProvider,
  model: S.String,
  name: S.String,
  levels: S.Array(Effort),
  preferred: Effort,
  context: S.Int,
  fast: S.optionalKey(S.Boolean),
});

export type DiscoveredModel = typeof DiscoveredModel.Type;

export const Discovery = S.Struct({
  environment: S.optionalKey(S.String),
  accountClaude: S.optionalKey(S.Boolean),
  models: S.Array(DiscoveredModel),
  warnings: S.Array(S.String),
  refresh: S.Boolean,
});

export type Discovery = typeof Discovery.Type;
