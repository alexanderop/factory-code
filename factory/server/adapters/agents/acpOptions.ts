import { Schema as S } from "effect";
import {
  Effort,
  validModelId,
  type AcpProvider,
  type DiscoveredModel,
} from "../../../shared/models.ts";

const option = S.is(
  S.Struct({
    id: S.String,
    type: S.Literal("select"),
    category: S.optionalKey(S.NullOr(S.String)),
    currentValue: S.String,
    options: S.Array(S.Json),
  }),
);

const choice = S.is(S.Struct({ value: S.String, name: S.String }));
const group = S.is(S.Struct({ options: S.Array(S.Json) }));
const options = S.is(S.Struct({ configOptions: S.Array(S.Json) }));

const legacy = S.is(
  S.Struct({
    models: S.Struct({
      currentModelId: S.String,
      availableModels: S.Array(S.Json),
    }),
  }),
);

const oldChoice = S.is(S.Struct({ modelId: S.String, name: S.String }));
const effort = S.is(Effort);

export function readOptions(data: S.Json) {
  if (!options(data)) return;
  const selects = data.configOptions.filter(option);

  const model =
    selects.find((o) => o.category === "model") ??
    selects.find((o) => o.id === "model");

  const reasoning =
    selects.find((o) => o.category === "thought_level") ??
    selects.find((o) =>
      ["reasoning_effort", "reasoningEffort", "thought_level"].includes(o.id),
    );

  return { model, reasoning };
}

function choices(rows: readonly S.Json[]) {
  return rows.flatMap((row) =>
    group(row) ? row.options.filter(choice) : choice(row) ? [row] : [],
  );
}

export function sessionOptions(data: S.Json) {
  const config = readOptions(data);
  const models = legacy(data) ? data.models : undefined;
  const current = config?.model?.currentValue ?? models?.currentModelId;

  const items = config?.model
    ? choices(config.model.options)
    : (models?.availableModels ?? []).flatMap((row) =>
        oldChoice(row) ? [{ value: row.modelId, name: row.name }] : [],
      );

  const reasoning = config?.reasoning;

  const levels = choices(reasoning?.options ?? []).flatMap(({ value }) =>
    value && effort(value) ? [value] : [],
  );

  const preferred =
    levels.find((level) => level === reasoning?.currentValue) ?? "";

  return {
    items,
    current,
    modelId: config?.model?.id,
    effortId: reasoning?.id,
    levels: [...new Set(levels)],
    preferred,
  };
}

export function acpModels(
  provider: AcpProvider,
  data: S.Json,
): DiscoveredModel[] {
  const { items, current, levels, preferred } = sessionOptions(data);
  const result = new Map<string, DiscoveredModel>();

  for (const { value: model, name } of items) {
    if (!validModelId(model) || result.has(model)) continue;
    const label = name.trim().slice(0, 100);
    result.set(model, {
      provider,
      model,
      name: /\p{C}/u.test(label) ? "" : label,
      levels: model === current ? levels : [],
      preferred: model === current ? preferred : "",
      context: 0,
    });

    if (result.size === 1000) break;
  }

  return [...result.values()];
}

export function openCodeModels(output: string): DiscoveredModel[] {
  const ids = new Set(output.split(/\r?\n/).map((line) => line.trim()));
  const rows: DiscoveredModel[] = [];

  for (const model of ids) {
    if (!validModelId(model) || !model.includes("/") || model.endsWith("/"))
      continue;
    rows.push({
      provider: "opencode",
      model,
      name: model,
      levels: [],
      preferred: "",
      context: 0,
    });

    if (rows.length === 1000) break;
  }

  return rows;
}
