import { Schema as S } from "effect";

export const Provider = S.Literals([
  "example",
  "codex",
  "claude-code",
  "factory",
]);
export type Provider = typeof Provider.Type;
export const Edge = S.Struct({ to: S.String, when: S.String });
export type Edge = typeof Edge.Type;
const Worker = S.Struct({
  id: S.String,
  role: S.String,
  body: S.String,
  model: S.String,
  provider: S.String,
});
export type Worker = typeof Worker.Type;
const Stage = S.Struct({
  id: S.String,
  label: S.String,
  worker: S.String,
  prompt: S.String,
  inputs: S.String,
  outputs: S.String,
  edges: S.Array(Edge),
  gate: S.NullOr(
    S.Struct({ question: S.String, answers: S.String, condition: S.String }),
  ),
});
export type Stage = typeof Stage.Type;
export const Factory = S.Struct({
  name: S.String,
  path: S.String,
  source: S.String,
  workers: S.Array(Worker),
  steps: S.Array(Stage),
  start: S.Array(Edge),
  warning: S.String,
});
export type Factory = typeof Factory.Type;
export const Mode = S.Literals(["off", "fallback", "all"]);
export const Preferences = S.Struct({ mode: Mode, enabled: S.Boolean });
export type Preferences = typeof Preferences.Type;
export const Defaults = S.Struct({
  ...Preferences.fields,
  root: S.String,
  factory: S.NullOr(Factory),
  problem: S.String,
  text: S.String,
  textProblem: S.String,
  revision: S.String,
  factoryRevision: S.String,
});
export type Defaults = typeof Defaults.Type;
const sources = {
  inherited: S.optionalKey(S.Boolean),
  instructionSource: S.optionalKey(S.String),
};
export const Project = S.Struct({
  ...sources,
  factoryRevision: S.optionalKey(S.String),
  id: S.String,
  name: S.String,
  path: S.String,
  revision: S.String,
  branch: S.String,
  example: S.Boolean,
  problem: S.String,
  factory: S.NullOr(Factory),
});
export type Project = typeof Project.Type;
export const HtmlCard = S.Struct({
  title: S.String,
  html: S.String,
  height: S.Number,
});
export type HtmlCard = typeof HtmlCard.Type;
export const Entry = S.Struct({
  card: S.optionalKey(HtmlCard),
  stage: S.String,
  kind: S.Literals([
    "html",
    "request",
    "running",
    "result",
    "route",
    "gate",
    "answer",
    "error",
    "log",
  ]),
  text: S.String,
  time: S.Number,
  duration: S.Number,
});
export type Entry = typeof Entry.Type;
export const Run = S.Struct({
  ...sources,
  instructions: S.optionalKey(S.String),
  id: S.String,
  project: S.String,
  title: S.String,
  provider: Provider,
  model: S.String,
  branch: S.String,
  cwd: S.String,
  base: S.String,
  status: S.Literals([
    "running",
    "waiting",
    "completed",
    "cancelled",
    "failed",
    "interrupted",
  ]),
  stage: S.String,
  entries: S.Array(Entry),
  diff: S.String,
  created: S.Number,
  updated: S.Number,
  archived: S.Boolean,
  factory: Factory,
});
export type Run = typeof Run.Type;
export const State = S.Struct({
  defaults: Defaults,
  projects: S.Array(Project),
  runs: S.Array(Run),
  providers: S.Array(S.String),
  database: S.String,
});
export type State = typeof State.Type;
export const Action = S.TaggedUnion({
  AttachHtml: { id: S.String, card: HtmlCard },
  CreateGlobal: { revision: S.String },
  SaveDefaults: { ...Preferences.fields, text: S.String, revision: S.String },
  ReloadDefaults: {},
  FactoryEdit: {
    id: S.String,
    revision: S.String,
    source: S.String,
    save: S.Boolean,
  },
  Add: { path: S.String },
  Refresh: { id: S.String },
  Remove: { id: S.String },
  Start: {
    project: S.String,
    provider: Provider,
    prompt: S.String,
    model: S.String,
    from: S.String,
    revision: S.String,
  },
  Answer: {
    id: S.String,
    approve: S.Boolean,
    note: S.String,
    version: S.Number,
  },
  Stop: { id: S.String },
  Archive: { id: S.String, value: S.Boolean },
  Rename: { id: S.String, title: S.String },
});
export type Action = typeof Action.Type;
export const Reply = S.Struct({ state: State, id: S.String });
export const promptExample =
  "Fix duplicate todos when the same item is submitted twice.";
export const label = (s: string) =>
  s === "qa"
    ? "QA"
    : s.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase());
export const providerName = (s: string) =>
  ({
    example: "Local demo",
    codex: "Codex",
    "claude-code": "Claude Code",
    factory: "Factory defaults",
  })[s] ?? s;
