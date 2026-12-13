import { Workspace } from "../../app/definition.ts";
import {
  choose,
  fresh,
  selected,
  projectOf,
  usesDirect,
  environmentOf,
  githubAvailable,
} from "../../app/model.ts";
import { setupBrief, designForm } from "../studio/setup.ts";
import { Request } from "../../app/ports.ts";
import { Action } from "../../../shared/contracts.ts";

export const threadUpdates = {
  Filter: Workspace.update("Filter", ($, { project, filter }) =>
    $.evolve({ modal: "", projectFilter: project, filter }),
  ),
  Select: Workspace.update("Select", ($, { id }) => choose($.model, id)),
  New: Workspace.update("New", ($, { id, github }) => ({
    ...fresh($.model, id),
    runner: github ? "github" : "local",
  })),
  Submit: Workspace.update("Submit", ($) => {
    const m = $.model,
      p = projectOf(m),
      r = selected(m);

    if (!p || !m.draft.trim() || m.busy) return m;

    if (!r && m.runner === "local") {
      const brief = setupBrief(m.draft);

      if (brief !== undefined) return $.evolve(designForm(m, "project", brief));
    }

    if (!r && m.runner !== "local" && m.runner !== "github") {
      if (!environmentOf(m))
        return $.evolve({ error: "Choose an available environment." });

      return $.evolve({ busy: true, error: "" }).run(
        Request.make({
          action: Action.cases.CheckRunner.make({
            environment: m.runner,
            project: p.id,
            prompt: m.draft,
            provider: m.provider,
            model: m.model.trim(),
            direct: usesDirect(m),
          }),
        }),
      );
    }

    if (!r && m.runner === "github" && !githubAvailable(p))
      return $.evolve({
        error: "GitHub Actions is unavailable. Choose a new environment.",
      });

    if (!r && m.runner === "github" && p.actionsRepo) {
      return $.evolve({ busy: true, error: "" }).run(
        Request.make({
          action: Action.cases.CheckCloud.make({
            project: p.id,
            repo: p.actionsRepo,
            prompt: m.draft,
          }),
        }),
      );
    }

    if (m.modal !== "Confirm run")
      return $.evolve({ modal: "Confirm run", error: "" });

    return $.evolve({ busy: true, error: "" }).run(
      Request.make({
        action: Action.cases.Start.make({
          project: p.id,
          revision: p.revision,
          from: r?.id ?? "",
          direct: usesDirect(m),
          provider: m.provider,
          model: m.model.trim(),
          prompt: m.draft,
        }),
      }),
    );
  }),
};
