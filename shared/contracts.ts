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
    S.Struct({
      name: S.optionalKey(S.String),
      question: S.String,
      answers: S.String,
      condition: S.String,
    }),
  ),
});

export type Stage = typeof Stage.Type;

export const Dispatch = S.Struct({ workflow: S.String, input: S.String });

export type Dispatch = typeof Dispatch.Type;

export const EnvironmentPolicy = S.Struct({
  allow: S.optionalKey(S.Array(S.String)),
  recommend: S.optionalKey(S.String),
});

export const Capabilities = S.Struct({
  agents: S.Array(S.String),
  factoryReady: S.Boolean,
  modelAccess: S.String,
});

export const Environment = S.Struct({
  capabilities: S.Record(S.String, Capabilities),
  id: S.String,
  name: S.String,
  url: S.String,
  tokenKey: S.String,
  projects: S.Record(S.String, S.String),
});

export type Environment = typeof Environment.Type;

export const RemoteInfo = S.Struct({
  project: S.String,
  branch: S.String,
  head: S.String,
  revision: S.String,
  factory: S.String,
  fingerprint: S.String,
  warning: S.String,
  agents: S.Array(S.String),
  modelAccess: S.String,
  instructionSource: S.String,
});

export type RemoteInfo = typeof RemoteInfo.Type;

export const RemotePlan = S.Struct({
  ...RemoteInfo.fields,
  token: S.String,
  environment: S.String,
  provider: Provider,
  model: S.String,
  direct: S.Boolean,
});

export type RemotePlan = typeof RemotePlan.Type;

export const Factory = S.Struct({
  environments: S.optionalKey(EnvironmentPolicy),
  dispatch: S.optionalKey(Dispatch),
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

export const CloudPlan = S.Struct({
  dispatch: S.optionalKey(Dispatch),
  token: S.String,
  repo: S.String,
  branch: S.String,
  visibility: S.String,
  login: S.String,
  issue: S.Number,
  title: S.String,
  body: S.String,
});

export type CloudPlan = typeof CloudPlan.Type;

export const CloudRun = S.Struct({
  dispatch: S.optionalKey(Dispatch),
  repo: S.String,
  issue: S.Number,
  previous: S.Number,
  runId: S.String,
  pr: S.String,
  summary: S.String,
  phase: S.Literals([
    "Submitting",
    "Requested",
    "Running",
    "Ready for review",
    "Blocked",
    "Failed",
    "Cancelled",
    "Completed",
    "Unconfirmed",
  ]),
});

export type CloudRun = typeof CloudRun.Type;

export const Project = S.Struct({
  actionsRepo: S.optionalKey(S.String),
  ...sources,
  factoryRevision: S.optionalKey(S.String),
  localFactory: S.optionalKey(S.NullOr(Factory)),
  id: S.String,
  name: S.String,
  path: S.String,
  revision: S.String,
  branch: S.String,
  example: S.Boolean,
  problem: S.String,
  factoryProblem: S.optionalKey(S.String),
  factory: S.NullOr(Factory),
});

export type Project = typeof Project.Type;

export const HtmlCard = S.Struct({
  title: S.String,
  html: S.String,
  height: S.Number,
});

export type HtmlCard = typeof HtmlCard.Type;

export const DesignScope = S.Literals(["project", "global"]);

export type DesignScope = typeof DesignScope.Type;

export const Proposal = S.Struct({
  scope: DesignScope,
  summary: S.String,
  revision: S.String,
  source: S.String,
});

export type Proposal = typeof Proposal.Type;

export const Entry = S.Struct({
  decision: S.optionalKey(
    S.Struct({ index: S.Number, to: S.String, when: S.String }),
  ),
  proposal: S.optionalKey(Proposal),
  card: S.optionalKey(HtmlCard),
  stage: S.String,
  kind: S.Literals([
    "proposal",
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
  remote: S.optionalKey(
    S.Struct({
      environment: S.String,
      name: S.String,
      project: S.String,
      version: S.Number,
      notice: S.String,
    }),
  ),
  cloud: S.optionalKey(CloudRun),
  design: S.optionalKey(DesignScope),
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
  environments: S.Array(Environment),
  starter: S.NullOr(Factory),
  defaults: Defaults,
  projects: S.Array(Project),
  runs: S.Array(Run),
  providers: S.Array(S.String),
  database: S.String,
});

export type State = typeof State.Type;

export const Action = S.TaggedUnion({
  ConnectRunner: {
    name: S.String,
    url: S.String,
    tokenKey: S.String,
    project: S.String,
    alias: S.String,
  },
  BindRunner: { environment: S.String, project: S.String, alias: S.String },
  DeleteRunner: { environment: S.String },
  CheckRunner: {
    project: S.String,
    environment: S.String,
    prompt: S.String,
    provider: Provider,
    model: S.String,
    direct: S.Boolean,
  },
  StartRunner: { token: S.String },
  RefreshRunner: { id: S.String },
  CheckCloud: { project: S.String, repo: S.String, prompt: S.String },
  StartCloud: { token: S.String },
  RefreshCloud: { id: S.String },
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
    direct: S.optionalKey(S.Boolean),
    design: S.optionalKey(DesignScope),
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

export const Reply = S.Struct({
  state: State,
  id: S.String,
  plan: S.optionalKey(CloudPlan),
  remotePlan: S.optionalKey(RemotePlan),
});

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

// A project may constrain its own factory. A direct thread never runs that factory.
export const projectFactory = (p: Project) =>
  p.inherited ? p.localFactory : p.factory;

export function permitted(f: Factory | null | undefined, name: string) {
  const allow = f?.environments?.allow;

  return !allow || allow.includes(name);
}

export function localFactoryReady(p: Project) {
  return !!p.factory && !p.factory.warning && permitted(p.factory, "local");
}
