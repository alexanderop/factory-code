import { Schema } from "effect";
import { matchRank } from "../../../shared/projectPicker.ts";
import {
  AcpProvider,
  isAcpProvider,
  type AgentChoice,
  Effort,
  modelOptions,
  effortLabel,
  levels,
  LocalProvider,
  modelKey,
  sameChoice,
  validModelId,
  type ModelChoice,
  type NamedModel,
} from "../../../shared/models.ts";
import { projectOf, selected, usesDirect } from "../../app/model.ts";
import { providerName, type Provider } from "../../../shared/contracts.ts";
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
  m: Pick<Model, "provider" | "model" | "effort" | "speed" | "comparisons">,
): readonly ModelChoice[] {
  return local(m.provider)
    ? [
        {
          provider: m.provider,
          model: m.model.trim(),
          ...modelOptions(m.effort, m.speed),
        },
        ...m.comparisons,
      ]
    : [];
}

export function activeChoices(
  m: Parameters<typeof targets>[0],
): readonly AgentChoice[] {
  if (isAcpProvider(m.provider))
    return [
      { provider: m.provider, model: m.model, ...modelOptions(m.effort) },
    ];

  return targets(m);
}

export function acpCatalog(m: Model, provider: string) {
  const entry = m.acpCatalogs[provider];
  const { environment, project } = modelTarget(m);

  return entry?.environment === environment && entry.project === project
    ? entry
    : undefined;
}

export function modelTitle(choice: AgentChoice) {
  return (
    providerName(choice.provider) +
    " · " +
    (choice.model || "Provider default") +
    (choice.effort ? " · " + effortLabel(choice.effort) : "") +
    (choice.speed === "priority" ? " · Fast" : "")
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

  for (const row of m.data.models.favorites ?? []) add(row.provider, row.model);

  for (const row of targets(m)) add(row.provider, row.model);

  for (const row of m.data.models.defaults) add(row.provider, row.model);

  const environment = modelTarget(m).environment;

  for (const run of m.data.runs)
    if (!run.cloud && (run.remote?.environment ?? "local") === environment)
      add(run.provider, run.model);

  for (const p of m.data.projects)
    for (const w of p.factory?.workers ?? []) add(w.provider, w.model);

  return [...seen.values()];
}

export function modelDialog(m: Model) {
  return m.embedded &&
    modelTarget(m).environment === "local" &&
    !m.comparisons.length &&
    !isAcpProvider(m.provider)
    ? "Quick models"
    : "Choose models";
}

export function canChooseModels(m: Model) {
  const run = selected(m);

  if (!run)
    return (
      m.runner !== "github" &&
      (m.runner !== "local" ||
        usesDirect(m) ||
        !projectOf(m)?.factory?.sketchcastRunner)
    );

  if (!run.remote && run.factory.sketchcastRunner) return false;

  return (
    !run.archived &&
    !run.cloud &&
    run.provider !== "example" &&
    (!run.remote || (run.remote.interactive && run.remote.version > 0)) &&
    (run.status !== "waiting" || m.followUp)
  );
}

export function canCompare(m: Model) {
  const project = projectOf(m);

  return (
    !isAcpProvider(m.provider) &&
    !m.thread &&
    m.runner === "local" &&
    !!project &&
    !project.folder &&
    project.branch !== "Preview"
  );
}

export function pickerProviders(m: Model) {
  const run = selected(m);
  const direct = run ? !run.factory.path : usesDirect(m);
  const { providers } = modelTarget(m);
  const ids: Provider[] = ["codex", "claude-code"];

  if (!direct) ids.unshift("factory");
  else
    for (const id of AcpProvider.literals) {
      if (providers.includes(id)) ids.push(id);
    }

  return ids;
}

export function pickerRows(m: Model) {
  const ids = pickerProviders(m);
  const tab = m.modelFilter || m.provider;
  const query = m.query.trim();
  const words = query ? query.toLowerCase().split(/\s+/) : [];
  const favorites = new Set(m.data.models.favorites?.map(modelKey));

  const rows: {
    provider: Provider;
    model: string;
    name: string;
    favorite: boolean;
    custom: boolean;
    rank: number;
  }[] = [];

  function add(
    provider: Provider,
    model: string,
    name: string,
    custom = false,
  ) {
    const favorite = favorites.has(provider + "/" + model);

    if (!query && !(tab === "favorites" ? favorite : tab === provider)) return;

    const fields = [
      name || model || "Provider default",
      model,
      providerName(provider),
      provider,
    ];

    let rank = 0;

    for (const word of words) {
      if (custom) break;
      const score = Math.min(...fields.map((field) => matchRank(field, word)));

      if (!Number.isFinite(score) || (score === 3 && word.length < 3)) return;
      rank += score;
    }

    rows.push({ provider, model, name, favorite, custom, rank });
  }

  for (const id of ids) {
    if (local(id)) continue;
    add(id, "", id === "factory" ? providerName(id) : "");

    if (isAcpProvider(id)) {
      const listed = new Set<string>();

      for (const row of acpCatalog(m, id)?.models ?? []) {
        listed.add(row.model);
        add(id, row.model, row.name);
      }

      for (const row of [...(m.data.models.favorites ?? []), m]) {
        if (row.provider !== id || !row.model || listed.has(row.model))
          continue;
        listed.add(row.model);
        add(id, row.model, "");
      }
    }
  }

  for (const row of catalog(m)) add(row.provider, row.model, row.name);

  const provider = ids.find((id) => id === tab);

  if (
    provider &&
    provider !== "factory" &&
    validModelId(query) &&
    !rows.some((row) => row.model === query && row.provider === provider)
  )
    add(provider, query, query, true);

  return rows.sort(
    (a, b) =>
      Number(a.custom) - Number(b.custom) ||
      a.rank - b.rank ||
      Number(b.favorite) - Number(a.favorite),
  );
}

export function pick(m: Model, choice: ModelChoice, multiple: boolean) {
  const current = targets(m);
  const found = current.some((c) => sameChoice(c, choice));

  if (
    m.busy ||
    (multiple && !canCompare(m)) ||
    (choice.model && !validModelId(choice.model)) ||
    (!modelTarget(m).providers.includes(choice.provider) &&
      !(multiple && found && !m.thread))
  )
    return m;

  if (!multiple || m.thread)
    return {
      ...m,
      provider: choice.provider,
      model: choice.model,
      speed: current.find((c) => sameChoice(c, choice))?.speed ?? "",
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
    speed: first.speed ?? "",
    comparisons,
    error: "",
  };
}

export function metadata(m: Model, choice: AgentChoice) {
  if (isAcpProvider(choice.provider))
    return acpCatalog(m, choice.provider)?.models.find((row) =>
      sameChoice(row, choice),
    );

  return modelTarget(m).discovery?.models.find((c) => sameChoice(c, choice));
}

export function optionsFor(m: Model, choice: AgentChoice): readonly Effort[] {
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

export function setEffort(m: Model, choice: AgentChoice, effort: Effort) {
  if (
    m.busy ||
    modelTarget(m).environment !== "local" ||
    (effort && !optionsFor(m, choice).includes(effort))
  )
    return m;

  if (isAcpProvider(choice.provider)) {
    return m.provider === choice.provider && m.model === choice.model
      ? { ...m, effort, error: "" }
      : m;
  }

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

export function toggleFast(m: Model, choice: ModelChoice): Model {
  const active = targets(m).find((row) => sameChoice(row, choice));

  if (
    m.busy ||
    !active ||
    active.provider !== "codex" ||
    modelTarget(m).environment !== "local"
  )
    return m;
  const speed = active.speed === "priority" ? "default" : "priority";

  if (speed === "priority" && !metadata(m, active)?.fast) return m;

  if (m.provider === active.provider && m.model === active.model)
    return { ...m, speed, error: "" };

  return {
    ...m,
    comparisons: m.comparisons.map((row) =>
      sameChoice(row, active) ? { ...row, speed } : row,
    ),
    error: "",
  };
}

export function effortIssue(m: Model) {
  if (modelTarget(m).environment !== "local") return "";

  const unsupported = targets(m).find((row) => {
    const info = metadata(m, row);

    return row.speed === "priority" && info && !info.fast;
  });

  if (unsupported)
    return (
      "Fast mode is no longer available for " +
      unsupported.model +
      ". Turn it off before sending."
    );

  const invalid = activeChoices(m).find(
    (c) => c.effort && !optionsFor(m, c).includes(c.effort),
  );

  return invalid
    ? "Choose a supported reasoning level for " +
        invalid.model +
        " before sending."
    : "";
}

export function discoveryStatus(m: Model) {
  const { environment, providers, discovery: result } = modelTarget(m);

  const tab = m.modelFilter || m.provider;

  if (m.modal === "Choose models" && (m.query.trim() || tab === "favorites")) {
    const loading = pickerProviders(m).some(
      (id) => isAcpProvider(id) && acpCatalog(m, id)?.loading,
    );

    return loading
      ? "Loading models…"
      : pickerRows(m).filter((row) => !row.custom).length + " matches";
  }

  if (m.modal === "Choose models" && isAcpProvider(tab)) {
    const entry = acpCatalog(m, tab);
    const count = entry?.models.length ?? 0;

    return [
      environment !== "local" && "Paired runner",
      providerName(tab),
      !entry && !m.online
        ? "Offline"
        : !entry || entry.loading
          ? "Loading models…"
          : entry.warning && count
            ? count + " cached"
            : count + " found",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  if (m.discovering === environment) return "Reading model metadata…";

  if (!result) return "";

  if (m.modal === "Choose models" && local(tab) && !m.query.trim()) {
    const count = result.models.filter((row) => row.provider === tab).length;

    const source =
      tab === "codex"
        ? result.refresh
          ? "Codex CLI refresh"
          : "Bundled Codex catalog"
        : result.accountClaude
          ? "Claude account"
          : "Claude CLI aliases";

    return [
      environment !== "local" && "Paired runner",
      count + " found",
      source,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  const sources = [
    environment !== "local" && "Paired runner",
    providers.includes("codex") &&
      (result.refresh ? "Codex CLI refresh" : "Bundled Codex catalog"),
    providers.includes("claude-code") &&
      (result.accountClaude ? "Claude account" : "Claude CLI aliases"),
  ];

  return [result.models.length + " found", ...sources]
    .filter(Boolean)
    .join(" · ");
}
