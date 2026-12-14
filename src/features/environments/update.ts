import { validModelId } from "../../../shared/models.ts";
import { modelTarget, pickerProviders } from "../models/catalog.ts";
import { initialContext } from "../context/state.ts";
import { Workspace } from "../../app/definition.ts";
import {
  baseProject,
  draftMode,
  projectOf,
  environmentOf,
  modeFor,
} from "../../app/model.ts";
import { projectFactory } from "../../../shared/contracts.ts";

export const environmentUpdates = {
  Target: Workspace.update("Target", ($, { id }) => {
    const m = $.model,
      p = baseProject(m);

    const caps = m.data.environments.find((e) => e.id === id)?.capabilities[
      p.id
    ];

    const factory = !!projectFactory(p) && (caps?.factoryReady ?? true);

    return {
      ...m,
      context: initialContext,
      runner: id,
      runnerPermission: "standard",
      ...(id === "local"
        ? draftMode(m, p.id, undefined)
        : modeFor(m, factory, caps?.agents ?? [])),
      modal: "",
      error: "",
      cloudPlan: null,
      remotePlan: null,
    };
  }),
  Workflow: Workspace.update("Workflow", ($, { value }) => {
    const m = $.model;
    const local = m.runner === "local";
    const next = { ...m, workflow: value };

    const locked =
      value !== "direct" && projectOf(next).factory?.sketchcastRunner;

    const preserve =
      local &&
      !locked &&
      (m.provider === "codex" || m.provider === "claude-code");

    return {
      ...m,
      context: initialContext,
      ...(!preserve
        ? modeFor(
            m,
            value !== "direct",
            environmentOf(m)?.capabilities[m.project]?.agents,
          )
        : undefined),
      workflow:
        local && value === "factory"
          ? baseProject(m).inherited
            ? "global"
            : "project"
          : value,
      error: "",
    };
  }),
  Configure: Workspace.update("Configure", ($, { id }) => {
    const m = $.model,
      p = projectOf(m),
      env = m.data.environments.find((e) => e.id === id);

    return $.evolve({
      modal: env ? "Manage environment" : "Add environment",
      envId: id,
      envName: env?.name ?? "",
      envUrl: env?.url ?? "",
      envToken: env?.tokenKey ?? "",
      envAlias: env?.projects[p.id] ?? p.name,
      error: "",
    });
  }),
  Provider: Workspace.update("Provider", ($, { provider, model = "" }) => {
    if (
      $.model.busy ||
      !pickerProviders($.model).includes(provider) ||
      (provider !== "factory" &&
        !modelTarget($.model).providers.includes(provider)) ||
      (model && (!validModelId(model) || provider === "factory"))
    )
      return $.model;

    return $.evolve({
      context: initialContext,
      provider,
      model,
      effort:
        provider === $.model.provider && model === $.model.model
          ? $.model.effort
          : "",
      speed: "",
      comparisons: [],
      query: "",
      modal: model ? "Choose models" : "",
      modelFilter: provider,
      error: "",
      effortTarget: "",
    });
  }),
};
