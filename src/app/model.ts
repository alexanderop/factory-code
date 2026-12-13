import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import {
  Action,
  CloudPlan,
  RemotePlan,
  localFactoryReady,
  projectFactory,
  permitted,
  Provider,
  State,
  Mode,
  Defaults,
  DesignScope,
  Proposal,
} from "../../shared/contracts.ts";

const fields = [
  "project",
  "thread",
  "draft",
  "path",
  "query",
  "modal",
  "section",
  "detail",
  "model",
  "title",
  "error",
  "filter",
  "note",
  "projectFilter",
  "runner",
  "workflow",
  "envName",
  "envUrl",
  "envToken",
  "envAlias",
  "envId",
  "studioTab",
  "idea",
  "designer",
  "scope",
  "insertName",
  "insertFrom",
  "zoom",
  "editStage",
  "globalText",
  "defaultsRevision",
  "recording",
  "html",
  "expanded",
  "codeIndex",
] as const;

const values = {
  project: "",
  thread: "",
  draft: "",
  path: "",
  query: "",
  modal: "",
  section: "Activity",
  detail: "",
  model: "",
  title: "",
  error: "",
  filter: "Threads",
  projectFilter: "",
  runner: "local",
  workflow: "factory",
  envName: "",
  envUrl: "",
  envToken: "",
  envAlias: "",
  envId: "",
  studioTab: "Stages",
  idea: "",
  designer: "",
  scope: "project",
  insertName: "",
  insertFrom: "",
  zoom: "100",
  editStage: "",
  globalText: "",
  defaultsRevision: "",
  recording: "",
  html: "",
  expanded: "",
  codeIndex: "",
  note: "",
} satisfies Record<(typeof fields)[number], string>;

export const Model = S.Struct({
  // SAFETY: Each field is mapped once to Schema.String, preserving the complete literal key set.
  ...(Object.fromEntries(fields.map((k) => [k, S.String])) as Record<
    (typeof fields)[number],
    typeof S.String
  >),
  cloudPlan: S.NullOr(CloudPlan),
  remotePlan: S.NullOr(RemotePlan),
  trail: S.Array(S.Number),
  edits: S.Array(
    S.Struct({
      id: S.String,
      revision: S.String,
      original: S.String,
      source: S.String,
    }),
  ),
  drafts: S.Record(S.String, S.Struct({ text: S.String, note: S.String })),
  keys: S.Record(S.String, S.String),
  data: State,
  globalMode: Mode,
  globalEnabled: S.Boolean,
  loaded: S.Boolean,
  online: S.Boolean,
  busy: S.Boolean,
  desktop: S.Boolean,
  mac: S.Boolean,
  narrow: S.Boolean,
  compact: S.Boolean,
  side: S.Boolean,
  panel: S.Boolean,
  provider: Provider,
});

export type Model = typeof Model.Type;

export const initial: Model = {
  ...values,
  cloudPlan: null,
  remotePlan: null,
  drafts: {},
  keys: {},
  trail: [],
  edits: [],
  globalMode: "off",
  globalEnabled: false,
  data: {
    starter: null,
    environments: [],
    projects: [],
    runs: [],
    database: "",
    providers: [],
    defaults: {
      root: "",
      text: "",
      textProblem: "",
      problem: "",
      enabled: false,
      mode: "off",
      revision: "",
      factoryRevision: "",
      factory: null,
    },
  },
  loaded: false,
  online: false,
  busy: false,
  desktop: false,
  mac: false,
  narrow: false,
  compact: false,
  side: true,
  panel: true,
  provider: "factory",
};

export const Msg = UiSchema.TaggedEnum({
  Set: { key: S.Literals(fields), value: S.String },
  Provider: { provider: Provider },
  Target: { id: S.String },
  Workflow: { value: S.String },
  Configure: { id: S.String },
  Live: { state: State },
  Lost: {},
  Toggle: { key: S.Literals(["side", "panel"]) },
  Viewport: { key: S.Literals(["narrow", "compact"]), matches: S.Boolean },
  KeysSaved: { keys: S.Record(S.String, S.String) },
  KeysFailed: {},
  Native: { id: S.String, terminal: S.Boolean },
  Filter: { project: S.String, filter: S.String },
  Edit: {},
  EditLocal: {},
  EditGlobal: {},
  OpenProposal: { proposal: Proposal },
  Design: { scope: DesignScope },
  Trace: { trail: S.Array(S.Number) },
  Insert: { from: S.String },
  Shortcut: { command: S.String },
  Key: { chord: S.String },
  ResetKeys: {},
  Mode: { mode: Mode },
  ToggleInstructions: {},
  ChangeSource: { source: S.String, stage: S.optionalKey(S.String) },
  ResetSource: {},
  Select: { id: S.String },
  New: { id: S.String, github: S.optionalKey(S.Boolean) },
  Submit: {},
  Send: { action: Action },
  Done: {
    action: Action,
    id: S.String,
    defaults: Defaults,
    plan: S.NullOr(CloudPlan),
    remotePlan: S.NullOr(RemotePlan),
  },
  Error: { message: S.String },
  Close: {},
});

export type Msg = typeof Msg.Type;

export const set = (key: (typeof fields)[number], value: string) =>
  Msg.Set({ key, value });

export const send = (action: Action) => Msg.Send({ action });

export const selected = (m: Model) =>
  m.data.runs.find((r) => r.id === m.thread);

export const projectOf = (m: Model) =>
  m.data.projects.find((p) => p.id === (selected(m)?.project || m.project)) ??
  m.data.projects[0];

export function studioTarget(m: Model) {
  const p = projectOf(m),
    d = m.data.defaults;

  const global = m.section === "Global Studio";
  const factory = global ? d.factory : p.inherited ? p.localFactory : p.factory;

  return {
    id: global ? "global" : p.id,
    name: global ? "Global defaults" : p.name,
    factory: factory ?? m.data.starter,
    revision: !factory
      ? "new"
      : global
        ? d.factoryRevision
        : (p.factoryRevision ?? p.revision),
  };
}

export function defaultsForm(d: typeof Defaults.Type) {
  return {
    globalMode: d.mode,
    globalEnabled: d.enabled,
    globalText: d.text,
    defaultsRevision: d.revision,
  };
}

export function choose(m: Model, id: string, newProject = m.project) {
  const run = m.data.runs.find((r) => r.id === id);
  const drafts = { ...m.drafts };
  const previous = m.thread || "new/" + m.project;

  if (m.draft || m.note) drafts[previous] = { text: m.draft, note: m.note };
  else delete drafts[previous];
  const pending = drafts[id || "new/" + newProject];

  return {
    ...m,
    runner: "local",
    cloudPlan: null,
    remotePlan: null,
    thread: id,
    expanded: "",
    codeIndex: "",
    html: "",
    recording: "",
    project: run?.project ?? m.project,
    modal: "",
    drafts,
    draft: pending?.text ?? "",
    note: pending?.note ?? "",
    detail: "",
    query: "",
    error: "",
    section: "Activity",
    side: m.narrow ? false : m.side,
  };
}

export function fresh(m: Model, id: string): Model {
  const p = m.data.projects.find((p) => p.id === id) ?? m.data.projects[0];

  return {
    ...choose(m, "", id || p?.id || ""),
    project: id || p?.id || "",
    ...modeFor(m, !!p && localFactoryReady(p)),
    model: "",
    filter: "Threads",
  };
}

export function modeFor(
  m: Model,
  factory: boolean,
  providers: readonly string[] = m.data.providers,
): Pick<Model, "workflow" | "provider" | "model"> {
  return {
    workflow: factory ? "factory" : "direct",
    provider: factory
      ? "factory"
      : providers.includes("codex") || !providers.length
        ? "codex"
        : "claude-code",
    model: "",
  };
}

export const githubAvailable = (p: ReturnType<typeof projectOf>) =>
  !!p.actionsRepo && permitted(projectFactory(p), "github");

export function environmentOf(m: Model) {
  return m.data.environments.find((e) => e.id === m.runner);
}

export function usesDirect(m: Model) {
  const p = projectOf(m);

  return (
    !m.thread &&
    m.runner !== "github" &&
    (m.workflow === "direct" ||
      (m.runner === "local" ? !localFactoryReady(p) : !projectFactory(p)))
  );
}
