import {
  Action,
  workspaces,
  type Run,
  type State,
} from "../../../shared/contracts.ts";
import {
  ModelChange,
  checkChoice,
  checkModel,
  sameChoice,
  modelKey,
  type ModelSettings,
} from "../../../shared/models.ts";
import { explain } from "../../domain/errors.ts";

export function changeModels(
  state: State,
  { change, revision }: Extract<Action, { _tag: "Models" }>,
): ModelSettings {
  const { models } = state;

  if (models.revision !== revision)
    throw Error(
      "Model settings changed. Review the current list and try again.",
    );

  const next = { ...models, revision: revision + 1 };

  return ModelChange.match(change, {
    ClaudeInput: ({ enabled }) => ({ ...next, steerClaude: enabled }),
    NativeSessions: ({ enabled }) => ({ ...next, nativeSessions: enabled }),
    Streaming: ({ enabled }) => ({ ...next, streamCodex: enabled }),
    Favorite: ({ choice, favorite }) => {
      checkChoice(choice);

      const favorites = (models.favorites ?? []).filter(
        (row) => !sameChoice(row, choice),
      );

      if (favorite)
        favorites.push({ provider: choice.provider, model: choice.model });

      return { ...next, favorites };
    },
    Save: ({ provider, model, name }) => {
      checkModel(model);

      if (!model) throw Error("Enter a model ID.");
      const label = name.trim();

      if (
        label.length > 80 ||
        Array.from(label).some((c) => c.charCodeAt(0) < 32)
      )
        throw Error(
          "Use a single line of up to 80 characters for the display name.",
        );
      const row = { provider, model, name: label };

      return {
        ...next,
        custom: [...models.custom.filter((c) => !sameChoice(c, row)), row],
      };
    },
    Delete: (row) => {
      if (!models.custom.some((c) => sameChoice(c, row)))
        throw Error("This model is no longer saved.");

      return {
        ...next,
        custom: models.custom.filter((c) => !sameChoice(c, row)),
      };
    },
    Default: ({ project, choice }) => {
      if (!workspaces(state).some((p) => p.id === project))
        throw Error("Choose an existing project.");
      const defaults = models.defaults.filter((d) => d.project !== project);

      if (choice) {
        checkChoice(choice);

        if (!state.providers.includes(choice.provider))
          throw Error("Missing CLI for " + choice.provider);
        defaults.push({ project, ...choice });
      }

      return { ...next, defaults };
    },
  });
}

type Start = Extract<Action, { _tag: "Start" }>;

export function startModels(
  action: Extract<Action, { _tag: "StartModels" }>,
  providers: readonly string[],
  start: (
    action: Start,
    comparison: NonNullable<Run["comparison"]>,
    base: string | undefined,
  ) => string,
  baseOf: (id: string) => string,
) {
  const {
    models,
    project,
    prompt,
    direct,
    revision,
    attachments,
    threadAccess,
  } = action;

  if (models.length < 2 || new Set(models.map(modelKey)).size !== models.length)
    throw Error("Choose at least two distinct provider and model pairs.");

  for (const choice of models) {
    const { provider } = choice;
    checkChoice(choice);

    if (!providers.includes(provider))
      throw Error("Missing CLI for " + provider);
  }

  const comparison = action.submissionId ?? crypto.randomUUID();
  const ids: string[] = [];
  let base: string | undefined;

  // Each launch starts its own execution fiber. Preserve any runs already started
  // if a later checkout fails, and return exactly which targets were accepted.
  for (const choice of models) {
    try {
      const id = start(
        Action.cases.Start.make({
          ...(action.submissionId && {
            submissionId: action.submissionId + "-" + ids.length,
          }),
          project,
          prompt,
          direct,
          revision,
          from: "",
          ...(action.factorySelection
            ? { factorySelection: action.factorySelection }
            : undefined),
          draftGroup: action.draftGroup ?? "",
          permission: action.permission ?? "standard",
          ...choice,
          attachments: attachments ?? [],
          threadAccess: threadAccess ?? [],
        }),
        { id: comparison, ...choice },
        base,
      );

      ids.push(id);
      base ??= baseOf(id);
    } catch (error) {
      if (!ids.length) throw error;

      return {
        id: ids[0],
        batch: { ids, error: explain(error).slice(0, 800) },
      };
    }
  }

  return { id: ids[0], batch: { ids, error: "" } };
}
