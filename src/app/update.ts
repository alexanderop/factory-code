import { Workspace } from "./definition.ts";
import { Request, Native } from "./ports.ts";
import {
  choose,
  fresh,
  projectOf,
  defaultsForm,
  selected,
  modeFor,
} from "./model.ts";
import { localFactoryReady } from "../../shared/contracts.ts";
import { actionResult } from "./actionResult.ts";
import { shortcutUpdates } from "../features/shortcuts/update.ts";
import { studioUpdates } from "../features/studio/update.ts";
import { threadUpdates } from "../features/threads/update.ts";
import { environmentUpdates } from "../features/environments/update.ts";

export const update = Workspace.update({
  ...shortcutUpdates,
  ...studioUpdates,
  ...threadUpdates,
  ...environmentUpdates,
  Live: ($, { state }) => {
    const m = { ...$.model, data: state, online: true, loaded: true };

    if (!$.model.loaded) {
      const thread = state.runs.find((r) => !r.archived);

      return thread
        ? choose(m, thread.id)
        : fresh(m, state.projects[0]?.id ?? "");
    }

    if (
      !m.thread &&
      m.runner === "local" &&
      projectOf(m) &&
      (!projectOf($.model) ||
        localFactoryReady(projectOf(m)) !==
          localFactoryReady(projectOf($.model)))
    )
      return { ...m, ...modeFor(m, localFactoryReady(projectOf(m))) };

    return m;
  },
  Native: ($, { id, terminal }) => $.run(Native.make({ id, terminal })),
  Lost: ($) => $.evolve({ online: false }),
  Set: ($, { key, value }) => {
    const next = { ...$.model, [key]: value };

    switch (key) {
      case "editStage":
        return { ...next, insertFrom: "", studioTab: "Stages", error: "" };
      case "recording":
        return { ...next, error: "" };
      case "section":
        return { ...next, detail: "" };
      case "modal": {
        const modal = {
          ...next,
          error: "",
          query: "",
          title: value === "Add HTML" ? "" : (selected($.model)?.title ?? ""),
          recording: "",
          path: "",
        };

        return value === "Global defaults"
          ? { ...modal, ...defaultsForm($.model.data.defaults) }
          : modal;
      }

      default:
        return next;
    }
  },
  Close: ($) =>
    $.model.recording
      ? $.evolve({ recording: "", error: "" })
      : $.evolve({
          modal: "",
          cloudPlan: null,
          remotePlan: null,
          error: "",
          detail: "",
          query: "",
          expanded: "",
        }),
  Toggle: ($, { key }) => ({ ...$.model, [key]: !$.model[key] }),
  Mode: ($, { mode }) => $.evolve({ globalMode: mode }),
  ToggleInstructions: ($) =>
    $.evolve({ globalEnabled: !$.model.globalEnabled }),
  Send: ($, { action }) =>
    $.model.busy
      ? $.model
      : $.evolve({ busy: true, error: "" }).run(Request.make({ action })),
  Done: ($, result) => actionResult($.model, result),
  Error: ($, { message }) => {
    const failure = { error: message, busy: false };

    if (
      $.model.modal === "Confirm GitHub Actions" ||
      $.model.modal === "Confirm remote run"
    )
      return $.evolve({
        ...failure,
        modal: "",
        cloudPlan: null,
        remotePlan: null,
      });

    return $.evolve(failure);
  },
  Viewport: ($, { key, matches }) =>
    key === "narrow"
      ? $.evolve({ narrow: matches, side: matches ? false : $.model.side })
      : $.evolve({ compact: matches, panel: matches ? false : $.model.panel }),
});
