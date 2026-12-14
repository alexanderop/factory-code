import { Schema as S } from "effect";

export const LocalProvider = S.Literals(["codex", "claude-code"]);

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

export const ModelChoice = S.Struct({
  provider: LocalProvider,
  model: S.String,
  effort: S.optionalKey(Effort),
});

export type ModelChoice = typeof ModelChoice.Type;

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
  Delete: ModelChoice.fields,
  Default: { project: S.String, choice: S.NullOr(ModelChoice) },
});

export type ModelChange = typeof ModelChange.Type;

export const BatchResult = S.Struct({
  ids: S.Array(S.String),
  error: S.String,
});

export type BatchResult = typeof BatchResult.Type;

export function sameChoice(left: ModelChoice, right: ModelChoice) {
  return left.provider === right.provider && left.model === right.model;
}

export function modelKey(choice: ModelChoice) {
  return choice.provider + "/" + choice.model;
}

export function checkModel(model: string) {
  if (model && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,99}$/.test(model))
    throw Error("Invalid model name.");
}

export function checkChoice(choice: {
  provider: string;
  model: string;
  effort?: Effort;
}) {
  checkModel(choice.model);

  if (!choice.effort) return;

  if (!levels(choice.provider).includes(choice.effort))
    throw Error("Unsupported reasoning effort for this provider.");
}

export function effortFields(effort?: Effort) {
  return effort ? { effort } : {};
}

export const DiscoveryRequest = S.Struct({
  refresh: S.Boolean,
  environment: S.optionalKey(S.String),
  project: S.optionalKey(S.String),
});

export const DiscoveredModel = S.Struct({
  provider: LocalProvider,
  model: S.String,
  name: S.String,
  levels: S.Array(Effort),
  preferred: Effort,
  context: S.Int,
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
