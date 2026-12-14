import {
  type Defaults,
  type Factory,
  type FactorySource,
  type FactoryPreference,
  type Project,
  projectFactory,
} from "./contracts.ts";

// Resolve only new local drafts. Remote environments, project editing and existing
// threads continue to use their own definition or immutable run snapshot.
export function preferredFactory(
  p: Project,
  d: Defaults,
): FactoryPreference | undefined {
  if (p.folder) return;
  const saved = d.factories?.[p.id];

  if (saved) return saved;

  if (
    d.mode === "pstack-all" ||
    (d.mode === "pstack-fallback" &&
      !p.factory &&
      !p.problem &&
      !p.factoryProblem)
  )
    return "pstack";
}

export function sourceRevision(
  p: Project,
  d: Defaults,
  source: FactorySource,
  pstack: Factory | undefined,
) {
  switch (source) {
    case "global":
      return d.factoryRevision;
    case "project":
      return p.factoryRevision ?? p.revision;
    case "pstack":
      return pstack?.builtIn?.revision ?? "";
  }
}

export function selectFactory(
  p: Project,
  d: Defaults,
  pstack: Factory | undefined,
  source: FactorySource,
): Project {
  const local = projectFactory(p) ?? null;

  const factory = { project: local, global: d.factory, pstack: pstack ?? null }[
    source
  ];

  const factoryProblem = factory
    ? ""
    : (source === "global" ? d.problem : p.factoryProblem) ||
      "Selected factory unavailable. Choose a different workflow.";

  return {
    ...p,
    factory,
    inherited: source !== "project",
    localFactory: local,
    factoryProblem,
    problem:
      (p.problem === p.factoryProblem ? "" : p.problem) || factoryProblem,
  };
}
