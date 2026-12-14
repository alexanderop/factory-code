import { validModelId } from "../../../shared/models.ts";
import { modelTarget, pickerProviders } from "../models/catalog.ts";
import { initialContext } from "../context/state.ts";
import { Workspace } from "../../app/definition.ts";
import { projectOf, environmentOf, modeFor } from "../../app/model.ts";
import {
  hasProjectFactory,
  projectFactory,
} from "../../../shared/contracts.ts";

export const environmentUpdates = {
  Target: Workspace.update("Target", ($, { id }) => {
    const m = $.model,
      p = projectOf(m);

    const caps = m.data.environments.find((e) => e.id === id)?.capabilities[
      p.id
    ];

    const factory =
      id === "local"
        ? hasProjectFactory(p)
        : !!projectFactory(p) && (caps?.factoryReady ?? true);

    return {
      ...m,
      context: initialContext,
      runner: id,
      runnerPermission: "standard",
      ...modeFor(m, factory, id === "local" ? undefined : (caps?.agents ?? [])),
      modal: "",
      error: "",
      cloudPlan: null,
      remotePlan: null,
    };
  }),
  Workflow: Workspace.update("Workflow", ($, { value }) => ({
    ...$.model,
    context: initialContext,
    ...modeFor(
      $.model,
      value === "factory",
      environmentOf($.model)?.capabilities[projectOf($.model).id]?.agents,
    ),
    error: "",
  })),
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
      effort: "",
      speed: "",
      comparisons: [],
      query: "",
      modal: "",
      error: "",
      effortTarget: "",
    });
  }),
};
