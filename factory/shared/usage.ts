import { Schema as S } from "effect";

export const count = S.Int.check(S.isBetween({ minimum: 0, maximum: 1e12 }));
export const amount = S.Number.check(S.isBetween({ minimum: 0, maximum: 1e9 }));
export const name = S.String.check(S.isMaxLength(200));

// Input, read, write and output are disjoint. Reasoning is part of output.
export const Tokens = S.Struct({
  model: name,
  input: count,
  read: count,
  write: count,
  output: count,
  reasoning: S.optionalKey(count),
  contextWindow: S.optionalKey(count),
  cost: S.optionalKey(amount),
});

export type Tokens = typeof Tokens.Type;

export const Limit = S.Struct({
  window: name,
  status: S.Literals(["allowed", "allowed_warning", "rejected"]),
  fraction: S.optionalKey(
    S.Number.check(S.isBetween({ minimum: 0, maximum: 1 })),
  ),
  reset: S.optionalKey(S.Int),
});

export type Limit = typeof Limit.Type;

export const InputContext = S.Struct({
  input: count,
  model: name,
  contextWindow: S.optionalKey(count),
});

export type InputContext = typeof InputContext.Type;

export const Meter = S.Struct({
  context: S.optionalKey(InputContext),
  models: S.Array(Tokens).check(S.isMaxLength(100)),
  limits: S.Array(Limit).check(S.isMaxLength(32)),
});

export type Meter = typeof Meter.Type;

export const Reading = S.Struct({
  ...Meter.fields,
  selectedModel: S.optionalKey(name),
  time: S.Int,
  request: S.Int,
  provider: S.String,
  worker: S.String,
  project: S.String,
});

export type Reading = typeof Reading.Type;
