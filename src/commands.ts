import { designForm } from "./setup.ts";
import {
  choose,
  fresh,
  projectOf,
  selected,
  studioTarget,
  defaultsForm,
  type Model,
} from "./model.ts";
import { availableCommands, visibleRuns, type CommandId } from "./shortcuts.ts";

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
    panel: window.innerWidth > 1060 ? m.panel : false,
  };
}
export function execute(m: Model, command: string): Model {
  if (!m.loaded || m.busy) return m;
  const r = selected(m),
    runs = visibleRuns(m);
  const base = {
    ...m,
    modal: "",
    query: "",
    recording: "",
    error: "",
    detail: "",
    expanded: "",
  };
  const jump = (index: number) =>
    runs[index] ? choose(base, runs[index].id) : base;
  if (/^mod\+[1-9]$/.test(command)) return jump(Number(command.at(-1)) - 1);
  const spec = availableCommands(m).find(([id]) => id === command);
  if (!spec) return m;
  const id: CommandId = spec[0];
  switch (id) {
    case "palette":
      return {
        ...base,
        modal: m.modal === "Command palette" ? "" : "Command palette",
      };
    case "new":
      return fresh(base, m.projectFilter || projectOf(m).id);
    case "previous":
    case "next": {
      if (!runs.length) return base;
      const i = runs.findIndex((run) => run.id === m.thread);
      return jump(
        i < 0 ? 0 : (i + (id === "next" ? 1 : -1) + runs.length) % runs.length,
      );
    }
    case "design":
      return {
        ...base,
        ...designForm(m, m.section === "Global Studio" ? "global" : "project"),
      };
    case "studio":
      return edit(base);
    case "sidebar":
      return { ...base, side: !m.side };
    case "panel":
      return {
        ...base,
        section: "Activity",
        panel: m.section === "Activity" ? !m.panel : true,
      };
    case "changes":
    case "blueprint": {
      if (id === "changes" && r?.cloud) return m;
      const target = id === "changes" ? "Changes" : "Blueprint";
      return { ...base, section: m.section === target ? "Activity" : target };
    }
    case "preview": {
      const index = r?.entries.findLastIndex((e) => !!e.card) ?? -1;
      if (index < 0) return { ...base, modal: "Add HTML", title: "" };
      return {
        ...base,
        section: "Activity",
        expanded: m.expanded ? "" : String(index),
      };
    }
    case "defaults":
      return {
        ...base,
        ...defaultsForm(m.data.defaults),
        modal: "Global defaults",
      };
    case "search":
      return { ...base, modal: "Search" };
    case "add":
      return { ...base, modal: "Add project", path: "" };
    default:
      return { ...base, modal: spec[1] };
  }
}
