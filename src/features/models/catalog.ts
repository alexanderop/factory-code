import { Schema } from "effect";
import {
  Effort,
  effortFields,
  effortLabel,
  levels,
  LocalProvider,
  modelKey,
  sameChoice,
  type ModelChoice,
  type NamedModel,
} from "../../../shared/models.ts";
import { projectOf, selected } from "../../app/model.ts";
import { providerName } from "../../../shared/contracts.ts";
import type { Model } from "../../app/model.ts";

export function modelTarget(m: Model) {
  const environment = selected(m)?.remote?.environment ?? m.runner;
  const project = projectOf(m)?.id ?? "";

  const providers =
    environment === "local"
      ? m.data.providers
      : (m.data.environments.find((e) => e.id === environment)?.capabilities[
          project
        ]?.agents ?? []);

  const discovery =
    (m.discovery?.environment ?? "local") === environment ? m.discovery : null;

  return { environment, project, providers, discovery };
}

const local = Schema.is(LocalProvider);

export function targets(
  m: Pick<Model, "provider" | "model" | "effort" | "comparisons">,
): readonly ModelChoice[] {
  return local(m.provider)
    ? [
        {
          provider: m.provider,
          model: m.model.trim(),
          ...effortFields(m.effort),
        },
        ...m.comparisons,
      ]
    : [];
}

export function modelTitle(choice: ModelChoice) {
  return (
    providerName(choice.provider) +
    " · " +
    (choice.model || "Provider default") +
    (choice.effort ? " · " + effortLabel(choice.effort) : "")
  );
}

export function catalog(m: Model) {
  const seen = new Map<string, NamedModel>();

  function add(provider: string, model: string, name = "") {
    if (!local(provider)) return;
    const key = modelKey({ provider, model });

    if (!seen.has(key)) seen.set(key, { provider, model, name });
  }

  for (const provider of ["codex", "claude-code"]) add(provider, "");

  for (const row of m.data.models.custom)
    add(row.provider, row.model, row.name);

  for (const row of modelTarget(m).discovery?.models ?? [])
    add(row.provider, row.model, row.name);

  for (const row of targets(m)) add(row.provider, row.model);

  for (const row of m.data.models.defaults) add(row.provider, row.model);

  for (const run of m.data.runs)
    if (!run.remote && !run.cloud) add(run.provider, run.model);

  for (const p of m.data.projects)
    for (const w of p.factory?.workers ?? []) add(w.provider, w.model);

  return [...seen.values()];
}

export function pick(m: Model, choice: ModelChoice, multiple: boolean) {
  const current = targets(m);
  const found = current.some((c) => sameChoice(c, choice));

  if (
    (modelTarget(m).environment !== "local" && multiple) ||
    (!modelTarget(m).providers.includes(choice.provider) &&
      !(multiple && found && !m.thread))
  )
    return m;

  if (!multiple || m.thread)
    return {
      ...m,
      provider: choice.provider,
      model: choice.model,
      effort:
        choice.effort ??
        current.find((c) => sameChoice(c, choice))?.effort ??
        "",
      comparisons: [],
      error: "",
      modal: "",
    };

  const [first, ...comparisons] = found
    ? current.filter((c) => !sameChoice(c, choice))
    : [...current, choice];

  if (!first) return m;

  return {
    ...m,
    provider: first.provider,
    model: first.model,
    effort: first.effort ?? "",
    comparisons,
    error: "",
  };
}

export function metadata(m: Model, choice: ModelChoice) {
  return modelTarget(m).discovery?.models.find((c) => sameChoice(c, choice));
}

export function optionsFor(m: Model, choice: ModelChoice): readonly Effort[] {
  const discovered = metadata(m, choice);

  if (discovered) return discovered.levels;

  // Unlisted models defer compatibility to the CLI. Keep extended modes
  // that the user previously selected, without suggesting them on other models.
  const base = levels(choice.provider).filter(
    (level) => !["none", "minimal", "persistent", "ultra"].includes(level),
  );

  if (choice.effort && !base.includes(choice.effort))
    return [...base, choice.effort];

  return base;
}

export function setEffort(m: Model, choice: ModelChoice, effort: Effort) {
  if (
    m.busy ||
    m.runner !== "local" ||
    (effort && !optionsFor(m, choice).includes(effort))
  )
    return m;
  const [first, ...rest] = targets(m);

  if (!first) return m;

  if (sameChoice(first, choice)) return { ...m, effort, error: "" };

  return {
    ...m,
    comparisons: rest.map((c) =>
      sameChoice(c, choice) ? { ...c, effort } : c,
    ),
    error: "",
  };
}

export function effortIssue(m: Model) {
  if (m.runner !== "local") return "";

  const invalid = targets(m).find(
    (c) => c.effort && !optionsFor(m, c).includes(c.effort),
  );

  return invalid
    ? "Choose a supported reasoning level for " +
        invalid.model +
        " before sending."
    : "";
}
