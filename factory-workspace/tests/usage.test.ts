import { modelWindow } from "../server/adapters/agents/discovery.ts";
import { describe, it, expect } from "vitest";
import { Schema as S } from "effect";
import { providerOutput } from "../server/adapters/agents/provider-output.ts";
import { Reading, type Meter } from "../shared/usage.ts";
import {
  catalog,
  initialUsage,
  changePrices,
  priceLabels,
  report,
  day,
  turnTotals,
  byGroup,
} from "../src/features/usage/state.ts";

function parse(...events: S.Json[]) {
  const records: Meter[] = [];

  const provider = providerOutput((_, d) => {
    if (d?.usage) records.push(d.usage);
  });

  for (const event of events) {
    const line = JSON.stringify(event);
    provider.write(line.slice(0, 14));
    provider.write(line.slice(14) + "\n");
  }

  const status = provider.finish();
  provider.finish();

  return { records, status };
}

describe("CLI metering", () => {
  it("takes the latest complete Codex sample and partitions input without counting reasoning twice", () => {
    const sample = {
      type: "turn.completed",
      usage: {
        input_tokens: 30,
        output_tokens: 7,
        cached_input_tokens: 15,
        cache_write_input_tokens: 3,
        reasoning_output_tokens: 4,
      },
    };

    expect(
      parse(
        {
          type: "turn.completed",
          usage: { input_tokens: 2, output_tokens: 0 },
        },
        sample,
        sample,
      ).records,
    ).toEqual([
      {
        models: [
          { model: "", input: 12, read: 15, write: 3, output: 7, reasoning: 4 },
        ],
        limits: [],
      },
    ]);
  });
  it("keeps the most recent request separate from total turn usage", () => {
    const reported = parse(
      {
        type: "assistant",
        message: { model: "tiny", usage: { input_tokens: 700 }, content: [] },
      },
      {
        type: "assistant",
        parent_tool_use_id: "child",
        message: {
          model: "other",
          usage: { input_tokens: 99999 },
          content: [],
        },
      },
      {
        type: "assistant",
        message: {
          model: "tiny",
          usage: {
            input_tokens: 40,
            cache_read_input_tokens: 130,
            cache_creation_input_tokens: 30,
          },
          content: [],
        },
      },
      {
        type: "result",
        modelUsage: {
          tiny: { inputTokens: 1070, outputTokens: 75, contextWindow: 32000 },
        },
      },
    );

    expect(reported.records[0]?.context).toEqual({ model: "tiny", input: 200 });
    expect(reported.records[0]?.models[0]?.input).toBe(1070);

    const usage = {
      input_tokens: 4000,
      output_tokens: 260,
      model_context_window: 12000,
    };

    const totals = parse({ type: "turn.completed", usage });
    expect(totals.records[0]?.context).toBeUndefined();

    const recent = parse({
      type: "turn.completed",
      model: "gpt-test",
      usage: { ...usage, last: { inputTokens: 680 } },
    });

    expect(recent.records[0]?.context).toEqual({
      model: "gpt-test",
      input: 680,
      contextWindow: 12000,
    });
  });
  it("reuses reported window sizes only for the matching provider and model", () => {
    const codex = parse({
      type: "turn.completed",
      model: "gpt-test",
      usage: { input_tokens: 4, output_tokens: 1, model_context_window: 64000 },
    });

    const claude = parse({
      type: "result",
      modelUsage: {
        test: { inputTokens: 3, outputTokens: 2, contextWindow: 32000 },
      },
    });

    const base = { request: 0, time: 1000, worker: "agent", project: "test" };

    const readings = [
      Reading.make({
        ...base,
        ...codex.records[0],
        provider: "codex",
        selectedModel: "",
      }),
      Reading.make({
        ...base,
        ...claude.records[0],
        provider: "claude-code",
        selectedModel: "alias",
      }),
    ];

    expect(modelWindow("codex", "", readings)).toBe(64000);
    expect(modelWindow("codex", "gpt-test", readings)).toBe(64000);
    expect(modelWindow("codex", "alias", readings)).toBe(128000);
    expect(modelWindow("claude-code", "alias", readings)).toBe(32000);
    expect(modelWindow("claude-code", "", readings)).toBe(128000);
  });
  it("keeps a valid reply when counters are corrupt", () => {
    const result = parse(
      { type: "item.completed", item: { type: "agent_message", text: "Done" } },
      ...[-1, 0.5, 1, 1e16, "12"].map((input_tokens) => ({
        type: "turn.completed",
        usage: { input_tokens, cached_input_tokens: 2, output_tokens: 0 },
      })),
    );

    expect(result.status.text).toBe("Done");
    expect(result.records).toEqual([]);
  });
  it("uses the Claude model splits once and keeps only quota fields", () => {
    const info = {
      type: "rate_limit_event",
      rate_limit_info: {
        status: "allowed",
        rateLimitType: "weekly",
        utilization: 0.1,
      },
    };

    const event = {
      type: "result",
      usage: { input_tokens: 50, output_tokens: 0 },
      modelUsage: {
        a: {
          inputTokens: 20,
          outputTokens: 0,
          cacheReadInputTokens: 10,
          costUSD: 0,
        },
        b: {
          inputTokens: 30,
          outputTokens: 0,
          cacheCreationInputTokens: 4,
          costUSD: 0.5,
        },
      },
      total_cost_usd: 0.5,
    };

    const data = parse(
      info,
      {
        ...info,
        rate_limit_info: {
          ...info.rate_limit_info,
          utilization: 0.9,
          status: "allowed_warning",
          resetsAt: 1810000000,
          private: "secret",
        },
      },
      event,
      event,
    );

    expect(data.records).toEqual([
      {
        models: [
          { model: "a", input: 20, output: 0, read: 10, write: 0, cost: 0 },
          { model: "b", input: 30, output: 0, read: 0, write: 4, cost: 0.5 },
        ],
        limits: [
          {
            window: "weekly",
            status: "allowed_warning",
            fraction: 0.9,
            reset: 1810000000000,
          },
        ],
      },
    ]);
  });
  it("preserves aggregate usage on a failed result and ignores malformed splits", () => {
    const data = parse({
      type: "result",
      is_error: true,
      result: "Failed",
      total_cost_usd: 0.3,
      modelUsage: { wrong: {} },
      usage: {
        input_tokens: 10,
        cache_creation_input_tokens: 4,
        cache_read_input_tokens: 50,
        output_tokens: 5,
      },
    });

    expect(data.records[0].models).toEqual([
      { model: "", input: 10, write: 4, read: 50, output: 5, cost: 0.3 },
    ]);
    expect(data.status.error).toBe("Failed");
  });
});

describe("usage reports", () => {
  const now = 110 * day;
  const tokens = { model: "base", input: 10, read: 20, write: 10, output: 3 };

  const reading = Reading.make({
    time: now,
    request: 0,
    project: "p",
    provider: "codex",
    worker: "worker",
    models: [tokens],
    limits: [{ window: "weekly", status: "allowed" }],
  });

  const local = {
    id: "a",
    title: "A",
    usage: [
      reading,
      {
        ...reading,
        time: now - day,
        models: [{ ...tokens, model: "preview", cost: 0.03 }],
      },
      { ...reading, time: now - day * 8, request: 2, limits: [] },
    ],
  };

  const remote = {
    id: "b",
    title: "B",
    remote: {
      name: "Other",
      environment: "r",
      project: "p",
      version: 1,
      notice: "",
    },
    usage: [{ ...reading, time: now - 2 * day, project: "q" }],
  };

  const data = catalog([local, remote]);
  const [base, preview] = data.models.keys();
  it("filters by window and environment and keeps incomplete pricing visible", () => {
    const view = report(data, [], initialUsage, now);
    expect(view.totals).toMatchObject({
      total: 129,
      hit: 0.5,
      known: 1,
      missing: 2,
      cost: 0.03,
    });
    expect(view.snapshots).toHaveLength(2);
    expect(view.buckets.reduce((sum, b) => sum + b.totals.total, 0)).toBe(129);
    expect(
      report(data, [], { ...initialUsage, days: 1 }, now).totals.total,
    ).toBe(86);
    expect(
      report(data, [], { ...initialUsage, environment: "r" }, now).totals.total,
    ).toBe(43);
    expect(
      report(data, [], { ...initialUsage, project: "p", days: 90 }, now).totals
        .total,
    ).toBe(129);
    expect(
      report(data, [], { ...initialUsage, thread: "a", request: 2 }, now).totals
        .total,
    ).toBe(43);
  });
  it("keeps the reporting provider for mapped prices, limits and chart buckets", () => {
    const mixed = catalog([
      local,
      {
        ...remote,
        usage: [
          {
            ...reading,
            provider: "claude-code",
            models: [{ ...tokens, cost: 0.01 }],
          },
        ],
      },
    ]);

    const alias = {
      key: JSON.stringify(["claude-code", "base"]),
      target: base,
      rates: null,
    };

    const view = report(
      mixed,
      [alias],
      { ...initialUsage, provider: "claude-code" },
      now,
    );

    expect(view.totals).toMatchObject({ total: 43, cost: 0.01 });
    expect(view.rows).toMatchObject([{ key: base, provider: "claude-code" }]);
    expect(view.snapshots).toMatchObject([
      { env: "r", provider: "claude-code" },
    ]);
    expect(view.buckets.at(-1)?.providers.get("claude-code")?.total).toBe(43);
    expect(view.buckets.at(-1)?.providers.has("codex")).toBe(false);
  });
  it("filters original models before merging and treats free prices as known", () => {
    const prices = [
      {
        key: base,
        target: "",
        rates: { input: 0, output: 0, read: 0, write: 0 },
      },
      { key: preview, target: base, rates: null },
    ];

    const view = report(data, prices, initialUsage, now);
    expect(priceLabels(new Map(), prices.slice(1)).get(base)).toBe(
      "Codex · base",
    );
    expect(byGroup(view.rows, "key")).toMatchObject([
      { key: base, total: 129, cost: 0, known: 3, custom: 3 },
    ]);
    expect(
      report(data, prices, { ...initialUsage, model: preview }, now).totals
        .total,
    ).toBe(43);
    expect(turnTotals(local, prices).get(0)?.total).toBe(86);
    expect(
      changePrices(
        prices,
        { ...initialUsage, edit: base, target: preview },
        false,
      ),
    ).toMatch(/mapping/);
    expect(
      changePrices(
        prices,
        { ...initialUsage, edit: preview, input: "-1" },
        false,
      ),
    ).toMatch(/non-negative/);
  });
});
