import { Schema as S } from "effect";
import { AcpProvider, LocalProvider } from "../../../shared/models.ts";
import { amount, type Tokens, type Reading } from "../../../shared/usage.ts";
import { providerName, type Run } from "../../../shared/contracts.ts";

export const units = ["input", "read", "write", "output"] as const;

export const captions = {
  input: "Fresh input",
  read: "Cache reads",
  write: "Cache writes",
  output: "Output",
};

const premium = S.Number.check(S.isBetween({ minimum: 0, maximum: 10000 }));

const rates = S.Struct({
  input: amount,
  read: amount,
  write: amount,
  output: amount,
});

export const Prices = S.Array(
  S.Struct({
    premium: S.optionalKey(premium),
    key: S.String,
    target: S.String,
    rates: S.NullOr(rates),
  }),
);

export type Prices = typeof Prices.Type;

const CatalogRows = S.Array(
  S.Struct({
    provider: S.Literals([...LocalProvider.literals, ...AcpProvider.literals]),
    model: S.String.check(S.isMaxLength(200)),
    premium: S.optionalKey(premium),
    ...rates.fields,
  }),
).check(S.isMaxLength(500));

export function importPrices(prices: Prices, text: string): Prices {
  const rows = S.decodeSync(S.fromJsonString(CatalogRows))(text);

  if (!rows.length) throw Error("Empty price list.");
  const next = new Map(prices.map((rule) => [rule.key, rule]));

  for (const { provider, model, premium = 0, ...rates } of rows) {
    const key = JSON.stringify([provider, model]);
    next.set(key, { key, rates, premium, target: "" });
  }

  return [...next.values()];
}

export const tabs = ["Tokens", "Cost", "Limits", "Model prices"] as const;
export const periods = [1, 7, 30, 90] as const;

export const Usage = S.Struct({
  tab: S.Literals(tabs),
  days: S.Literals(periods),
  environment: S.String,
  provider: S.String,
  breakdown: S.Literals(["Model", "Time"]),
  model: S.String,
  project: S.String,
  thread: S.String,
  request: S.Int,
  catalog: S.String,
  premium: S.String,
  edit: S.String,
  target: S.String,
  input: S.String,
  read: S.String,
  write: S.String,
  output: S.String,
});

export type Usage = typeof Usage.Type;

export const initialUsage: Usage = {
  tab: "Tokens",
  days: 7,
  environment: "",
  provider: "",
  breakdown: "Model",
  model: "",
  project: "",
  thread: "",
  request: -1,
  catalog: "",
  premium: "0",
  edit: "",
  target: "",
  input: "",
  read: "",
  write: "",
  output: "",
};

export function editor(key: string, prices: Prices) {
  const rule = prices.find((p) => p.key === key);
  const price = rule?.rates;

  return {
    edit: key,
    target: rule?.target ?? "",
    premium: String(rule?.premium ?? 0),
    input: String(price?.input ?? ""),
    read: String(price?.read ?? ""),
    write: String(price?.write ?? ""),
    output: String(price?.output ?? ""),
  };
}

export function changePrices(prices: Prices, u: Usage, remove: boolean) {
  const rest = prices.filter((p) => p.key !== u.edit);

  if (remove) return rest;

  if (u.target) {
    if (
      u.target === u.edit ||
      rest.some((p) => p.target === u.edit || (p.key === u.target && p.target))
    )
      return "Choose a model without another mapping.";

    return [...rest, { key: u.edit, target: u.target, rates: null }];
  }

  if (
    units.some(
      (k) => !/^\d+(?:\.\d+)?$/.test(u[k].trim()) || Number(u[k]) > 1e9,
    )
  )
    return "Enter all four prices as non-negative numbers. Use 0 for a free category.";

  if (!S.is(premium)(Number(u.premium)))
    return "Use a premium between 0 and 10000 percent.";

  return [
    ...rest,
    {
      key: u.edit,
      premium: Number(u.premium),
      target: "",
      rates: {
        input: Number(u.input),
        read: Number(u.read),
        write: Number(u.write),
        output: Number(u.output),
      },
    },
  ];
}

type Source = Pick<Run, "id" | "title" | "remote" | "usage">;

export function catalog(runs: readonly Source[]) {
  const models = new Map<string, string>();
  const providers = new Map<string, string>();
  const environments = new Map([["local", "Local"]]);
  const entries = [];

  for (const run of runs) {
    const env = run.remote?.environment ?? "local";

    for (const reading of run.usage ?? []) {
      providers.set(reading.provider, providerName(reading.provider));
      environments.set(env, run.remote?.name ?? "Local");
      const source = { reading, env, thread: run.id, title: run.title };
      entries.push(source);

      for (const row of reading.models) {
        models.set(
          modelKey(reading, row),
          providerName(reading.provider) + " · " + (row.model || "CLI default"),
        );
      }
    }
  }

  return { models, providers, environments, entries };
}

type Catalog = ReturnType<typeof catalog>;

const parts = S.decodeSync(S.fromJsonString(S.Array(S.String)));

// An alias can outlive the only thread that used the target model.
export function priceLabels(models: Map<string, string>, prices: Prices) {
  const labels = new Map(models);

  for (const { key, target } of prices) {
    for (const id of [key, target]) {
      if (!id || labels.has(id)) continue;

      try {
        const [provider, model] = parts(id);
        labels.set(
          id,
          providerName(provider) + " · " + (model || "CLI default"),
        );
      } catch {
        labels.set(id, id);
      }
    }
  }

  return labels;
}

function modelKey(reading: Reading, row: Tokens) {
  return JSON.stringify([reading.provider, row.model]);
}

function priced(
  reading: Reading,
  tokens: Tokens,
  rules: Map<string, Prices[number]>,
) {
  const original = modelKey(reading, tokens);
  const key = rules.get(original)?.target || original;
  const price = rules.get(key)?.rates;

  const cost = price
    ? (units.reduce((sum, k) => sum + price[k] * tokens[k], 0) / 1e6) *
      (1 + (rules.get(key)?.premium ?? 0) / 100)
    : tokens.cost;

  return {
    key,
    original,
    provider: reading.provider,
    cost,
    tokens,
    time: reading.time,
    worker: reading.worker,
    custom: !!price,
  };
}

type Sample = ReturnType<typeof priced>;

export function summary(rows: readonly Sample[]) {
  const totals = {
    input: 0,
    read: 0,
    write: 0,
    output: 0,
    reasoning: 0,
    known: 0,
    custom: 0,
    cost: 0,
  };

  for (const row of rows) {
    for (const k of units) totals[k] += row.tokens[k];
    totals.reasoning += row.tokens.reasoning ?? 0;

    if (row.cost !== undefined) {
      totals.known++;
      totals.cost += row.cost;

      if (row.custom) totals.custom++;
    }
  }

  const input = totals.input + totals.read + totals.write;

  return {
    ...totals,
    total: input + totals.output,
    missing: rows.length - totals.known,
    hit: input ? totals.read / input : null,
  };
}

export type Total = ReturnType<typeof summary>;

export const day = 86400000;

export function report(data: Catalog, prices: Prices, u: Usage, now: number) {
  const rules = new Map(prices.map((p) => [p.key, p]));
  const rows = [];

  const snapshots = new Map<
    string,
    {
      time: number;
      provider: string;
      env: string;
      limit: Reading["limits"][number];
    }
  >();

  const span = u.days * day,
    start = now - span;

  const size = u.days === 1 ? 24 : u.days;
  const buckets = Array.from({ length: size }, () => new Array<Sample>());

  for (const { reading, env, thread, title } of data.entries) {
    if (u.environment && env !== u.environment) continue;
    const { time, provider, project, request } = reading;

    if (u.provider && u.provider !== provider) continue;

    for (const limit of reading.limits) {
      const key = JSON.stringify([provider, env, limit.window]);

      if ((snapshots.get(key)?.time ?? 0) < time)
        snapshots.set(key, { time, provider, env, limit });
    }

    if (
      u.thread &&
      (thread !== u.thread || (u.request >= 0 && request !== u.request))
    )
      continue;

    if (!u.thread && (time < start || time > now)) continue;

    if (u.project && project !== u.project) continue;

    for (const tokens of reading.models) {
      const row = priced(reading, tokens, rules);

      if (u.model && u.model !== row.original) continue;
      rows.push({ ...row, thread, title, project });
      buckets[
        Math.min(size - 1, Math.floor(((time - start) * size) / span))
      ]?.push(row);
    }
  }

  return {
    rows,
    totals: summary(rows),
    snapshots: [...snapshots.values()].sort((a, b) => b.time - a.time),
    buckets: buckets.map((bucket, i) => ({
      time: start + (i * span) / size,
      totals: summary(bucket),
      providers: new Map(
        byGroup(bucket, "provider").map((row) => [row.key, row]),
      ),
    })),
  };
}

export function byGroup<K extends "key" | "thread" | "project" | "provider">(
  rows: readonly (Sample & Record<K, string>)[],
  column: K,
) {
  const groups = new Map<string, Sample[]>();

  for (const row of rows) {
    const key = row[column];
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  return [...groups]
    .map(([key, group]) => ({ key, ...summary(group) }))
    .sort((a, b) => b.total - a.total);
}

export function turnTotals(run: Source, prices: Prices) {
  const rules = new Map(prices.map((p) => [p.key, p]));
  const turns = new Map<number, Sample[]>();

  for (const reading of run.usage ?? []) {
    const rows = turns.get(reading.request) ?? [];

    for (const tokens of reading.models)
      rows.push(priced(reading, tokens, rules));

    if (rows.length) turns.set(reading.request, rows);
  }

  return new Map([...turns].map(([index, rows]) => [index, summary(rows)]));
}

export function usageCommand(draft: string) {
  return draft.trim() === "/usage-limits";
}
