import {
  projectOf,
  selected,
  studioTarget,
  type Model,
} from "../../app/model.ts";

export function edit(m: Model, scope?: "project" | "global"): Model {
  const global = scope
    ? scope === "global"
    : m.modal === "Global defaults" || projectOf(m).inherited;

  const section = global ? "Global Studio" : "Studio";
  const f = studioTarget({ ...m, section }).factory;

  if (!f) return m;

  return {
    ...m,
    modal: "",
    section,
    zoom: "100",
    insertFrom: "",
    trail: [],
    studioTab:
      !m.detail &&
      !selected(m)?.stage &&
      (f.start.some((e) => e.when) ||
        f.steps.some((s) => s.edges.some((e) => e.when)))
        ? "Routes"
        : "Stages",
    editStage: m.detail || selected(m)?.stage || f.steps[0]?.id || "",
    detail: "",
    error: "",
    panel: !m.compact && m.panel,
  };
}
