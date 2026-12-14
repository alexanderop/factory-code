import { Schema as S } from "effect";
import {
  amount,
  count,
  name,
  Limit,
  type Meter,
  type Tokens,
} from "../../../shared/usage.ts";

const validCost = S.is(amount);
const validName = S.is(name);
const validCount = S.is(count);
const optional = S.optionalKey(count);

const codex = S.is(
  S.Struct({
    type: S.Literal("turn.completed"),
    usage: S.Struct({
      input_tokens: count,
      cached_input_tokens: optional,
      cache_write_input_tokens: optional,
      output_tokens: count,
      reasoning_output_tokens: S.optionalKey(S.Json),
      model_context_window: S.optionalKey(S.Json),
      last: S.optionalKey(S.Json),
    }),
    model: S.optionalKey(S.Json),
  }),
);

const claude = S.is(
  S.Struct({
    type: S.Literal("result"),
    usage: S.optionalKey(S.Json),
    modelUsage: S.optionalKey(S.Json),
    total_cost_usd: S.optionalKey(S.Json),
  }),
);

const aggregate = S.is(
  S.Struct({
    input_tokens: count,
    output_tokens: count,
    cache_creation_input_tokens: optional,
    cache_read_input_tokens: optional,
  }),
);

const latestCodex = S.is(S.Struct({ inputTokens: count }));

const latestClaude = S.is(
  S.Struct({
    type: S.Literals(["assistant", "message_start"]),
    message: S.Struct({
      model: name,
      usage: S.Struct({
        input_tokens: count,
        cache_creation_input_tokens: optional,
        cache_read_input_tokens: optional,
      }),
    }),
  }),
);

const split = S.is(
  S.Record(
    S.String,
    S.Struct({
      inputTokens: count,
      outputTokens: count,
      cacheReadInputTokens: optional,
      cacheCreationInputTokens: optional,
      costUSD: S.optionalKey(S.Json),
      thinkingTokens: S.optionalKey(S.Json),
      contextWindow: S.optionalKey(S.Json),
    }),
  ),
);

const quota = S.is(
  S.Struct({
    type: S.Literal("rate_limit_event"),
    rate_limit_info: S.Struct({
      status: Limit.fields.status,
      rateLimitType: S.optionalKey(name),
      resetsAt: S.optionalKey(S.Int),
      utilization: S.optionalKey(S.Json),
    }),
  }),
);

function capacity(value: S.Json | undefined) {
  return validCount(value) && value > 0 ? { contextWindow: value } : {};
}

function withCost(row: Tokens, cost: S.Json | undefined) {
  return validCost(cost) ? { ...row, cost } : row;
}

function thinking(row: Tokens, value: S.Json | undefined) {
  return validCount(value) && value <= row.output
    ? { ...row, reasoning: value }
    : row;
}

function rows(event: S.Json): readonly Tokens[] {
  if (codex(event)) {
    const u = event.usage;

    const read = u.cached_input_tokens ?? 0,
      write = u.cache_write_input_tokens ?? 0;

    const input = u.input_tokens - read - write;

    if (input < 0) return [];

    return [
      thinking(
        {
          ...capacity(u.model_context_window),
          model: validName(event.model) ? event.model : "",
          input,
          read,
          write,
          output: u.output_tokens,
        },
        u.reasoning_output_tokens,
      ),
    ];
  }

  if (!claude(event)) return [];
  const models: unknown = event.modelUsage;

  if (split(models)) {
    const pairs = Object.entries(models);

    if (
      pairs.length &&
      pairs.length <= 100 &&
      pairs.every(([id]) => id && validName(id)) &&
      (pairs.length === 1 ||
        !validCost(event.total_cost_usd) ||
        pairs.every(([, data]) => validCost(data.costUSD)))
    ) {
      return pairs.map(([model, data]) =>
        withCost(
          thinking(
            {
              model,
              ...capacity(data.contextWindow),
              input: data.inputTokens,
              read: data.cacheReadInputTokens ?? 0,
              write: data.cacheCreationInputTokens ?? 0,
              output: data.outputTokens,
            },
            data.thinkingTokens,
          ),
          data.costUSD ?? event.total_cost_usd,
        ),
      );
    }
  }

  const u = event.usage;

  if (!aggregate(u)) return [];

  return [
    withCost(
      {
        model: "",
        input: u.input_tokens,
        read: u.cache_read_input_tokens ?? 0,
        write: u.cache_creation_input_tokens ?? 0,
        output: u.output_tokens,
      },
      event.total_cost_usd,
    ),
  ];
}

// Each CLI process receives one request. Result and completion events are
// cumulative snapshots, even if a transport replays a line.
export function meter() {
  let models: readonly Tokens[] = [];
  let context: Meter["context"];
  const limits = new Map<string, Limit>();

  return {
    observe(event: S.Json) {
      if (quota(event)) {
        const info = event.rate_limit_info;
        const window = info.rateLimitType || "Subscription";
        let value: Limit = { window, status: info.status };
        const used = info.utilization;

        if (validCost(used) && used <= 1) value = { ...value, fraction: used };

        if (info.resetsAt && info.resetsAt > 0 && info.resetsAt < 1e11)
          value = { ...value, reset: info.resetsAt * 1000 };

        if (limits.has(window) || limits.size < 32) limits.set(window, value);

        return;
      }

      // Overall turn totals may combine many model calls. Only report
      // occupancy when a provider supplied the latest individual request.
      if (latestClaude(event)) {
        const u = event.message.usage;

        const input =
          u.input_tokens +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0);

        if (!validCount(input)) return;
        context = { model: event.message.model, input };

        return context;
      }

      const next = rows(event);

      if (next.length) models = next;

      if (codex(event) && latestCodex(event.usage.last)) {
        context = {
          ...capacity(event.usage.model_context_window),
          model: validName(event.model) ? event.model : "",
          input: event.usage.last.inputTokens,
        };

        return context;
      }
    },
    reading(): Meter | undefined {
      if (!models.length && !limits.size && !context) return;
      const result = { models, limits: [...limits.values()] };

      return context ? { ...result, context } : result;
    },
  };
}
