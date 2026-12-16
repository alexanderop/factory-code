import { Task } from "./tasks.ts";
import { ProjectProfile } from "./projectManagement.ts";
import { Cursor } from "./recovery.ts";
import { RewindDraft, RewindPlan } from "./rewind.ts";
import { Daily, DailyChange } from "./daily.ts";
import {
  RequestPolicy,
  Approval,
  PermissionChoice,
  PermissionMode,
} from "./permissions.ts";
import { Catalog } from "./projectActions.ts";
import { Reading } from "./usage.ts";
import { activityFields, sessionId } from "./activity.ts";
import { Attention, Visit } from "./attention.ts";
import {
  Grouping,
  SidebarPosition,
  Receipt,
  SidebarChange,
  SidebarTarget,
} from "./sidebar.ts";
import { ThreadSettings, Triage } from "./triage.ts";
import { Watch, WatchRequest } from "./watches.ts";
import { PullCheckout, PullRef, PullLinks } from "./pulls.ts";
import {
  AcpProvider,
  ModelChoice,
  Effort,
  Speed,
  ModelChange,
  ModelSettings,
  BatchResult,
} from "./models.ts";
import { ThreadAccess } from "./context.ts";
import { QuestionSet, StageDecision, replyFields } from "./questions.ts";
import { Attachment, optionalAttachments } from "./uploads.ts";
import { FileRequest, FileResult } from "./files.ts";
import { TurnCheckpoint, GitRequest, GitReview, Publication } from "./git.ts";
import { SideChat } from "./sideChats.ts";
import { ThreadGoal } from "./goals.ts";
import { Merge, Origin, branchRequest } from "./forks.ts";
import { MoveTarget } from "./relocation.ts";
import { IssueLinks } from "./issues.ts";
import { Schema as S } from "effect";

export const Provider = S.Literals([
  "example",
  ...AcpProvider.literals,
  "codex",
  "claude-code",
  "factory",
]);

export type Provider = typeof Provider.Type;

export const Edge = S.Struct({ to: S.String, when: S.String });

export type Edge = typeof Edge.Type;

export const EditRule = S.Union([
  S.Struct({ name: S.String, protect: S.Array(S.String) }),
  S.Struct({ name: S.String, allowOnly: S.Array(S.String) }),
]);

export const PassRule = S.Struct({
  stages: S.Array(S.String),
  checks: S.Array(S.Literals(["cleanup", "evidence", "page", "report"])),
});

const Hook = S.Struct({
  path: S.String,
  scope: S.Literals(["factory", "workerDefaults", "worker"]),
  strict: S.Boolean,
  afterWorker: S.Array(EditRule),
  afterPass: S.Array(PassRule),
  diagnostic: S.optionalKey(S.String),
});

export type Hook = typeof Hook.Type;

const Worker = S.Struct({
  hooks: S.optionalKey(S.Array(Hook)),
  id: S.String,
  role: S.String,
  body: S.String,
  model: S.String,
  provider: S.String,
});

export type Worker = typeof Worker.Type;

const Stage = S.Struct({
  description: S.optionalKey(S.String),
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
  workspace: S.optionalKey(S.Boolean),
  terminal: S.optionalKey(S.Boolean),
  interactive: S.optionalKey(S.Boolean),
  permissionModes: S.optionalKey(S.Array(PermissionMode)),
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
  workspace: S.optionalKey(S.Boolean),
  terminal: S.optionalKey(S.Boolean),
  nativeSessions: S.optionalKey(S.Boolean),
  goals: S.optionalKey(S.Boolean),
  interactive: S.optionalKey(S.Boolean),
  permissionModes: S.optionalKey(S.Array(PermissionMode)),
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

export const PairedOptions = S.Struct({
  workspace: S.optionalKey(S.Boolean),
  actions: S.optionalKey(S.Boolean),
  restartable: S.optionalKey(S.Boolean),
  transferable: S.optionalKey(S.Boolean),
  nativeSessions: S.optionalKey(S.Boolean),
  goals: S.optionalKey(S.Boolean),
  sessions: S.optionalKey(S.Boolean),
  permissions: S.optionalKey(S.Boolean),
  streamCodex: S.Boolean,
  steerClaude: S.Boolean,
});

export const RemotePlan = S.Struct({
  permission: S.optionalKey(PermissionMode),
  options: S.optionalKey(PairedOptions),
  ...RemoteInfo.fields,
  attachments: optionalAttachments,
  token: S.String,
  environment: S.String,
  provider: Provider,
  model: S.String,
  direct: S.Boolean,
});

export type RemotePlan = typeof RemotePlan.Type;

export const FactoryPlan = S.Struct({
  playbook: S.String,
  size: S.String,
  stages: S.Array(S.String),
});

export type FactoryPlan = typeof FactoryPlan.Type;

export const Factory = S.Struct({
  playbooks: S.optionalKey(
    S.Array(S.Struct({ id: S.String, description: S.String })),
  ),
  runnerScope: S.optionalKey(S.String),
  sketchcastRunner: S.optionalKey(S.String),
  environments: S.optionalKey(EnvironmentPolicy),
  dispatch: S.optionalKey(Dispatch),
  builtIn: S.optionalKey(
    S.Struct({ id: S.Literal("pstack"), revision: S.String }),
  ),
  name: S.String,
  path: S.String,
  source: S.String,
  workers: S.Array(Worker),
  steps: S.Array(Stage),
  start: S.Array(Edge),
  warning: S.String,
});

export type Factory = typeof Factory.Type;

export const Mode = S.Literals([
  "off",
  "fallback",
  "all",
  "pstack-fallback",
  "pstack-all",
]);

export const FactorySource = S.Literals(["project", "global", "pstack"]);

export type FactorySource = typeof FactorySource.Type;

const factorySelection = S.optionalKey(
  S.Struct({
    source: FactorySource,
    revision: S.String,
  }),
);

export const FactoryPreference = S.Literals([
  ...FactorySource.literals,
  "direct",
]);

export type FactoryPreference = typeof FactoryPreference.Type;

export const Preferences = S.Struct({
  mode: Mode,
  enabled: S.Boolean,
  factories: S.optionalKey(S.Record(S.String, FactoryPreference)),
});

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

export const scratchId = "scratch";

export const Project = S.Struct({
  profile: S.optionalKey(ProjectProfile),
  // Found in the project's files when the state is sent. Never stored.
  image: S.optionalKey(S.String),
  trustedRunner: S.optionalKey(S.String),
  folder: S.optionalKey(S.Boolean),
  githubRepo: S.optionalKey(S.String),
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

const submissionId = S.optionalKey(
  S.String.check(S.isPattern(/^[a-f0-9-]{36}(?:-\d+)?$/)),
);

export const Entry = S.Struct({
  submission: S.optionalKey(
    S.Struct({ id: S.String, run: S.String, fingerprint: S.String }),
  ),
  outcome: S.optionalKey(S.String),
  newSession: S.optionalKey(S.Boolean),
  compactRequest: S.optionalKey(S.Boolean),
  compaction: S.optionalKey(
    S.Struct({
      before: S.Int,
      after: S.Int,
      items: S.Int,
      omitted: S.Int,
      clipped: S.Int,
      provider: S.String,
      model: S.String,
    }),
  ),
  ...activityFields,
  agent: S.optionalKey(
    S.Struct({
      provider: S.String,
      model: S.String,
      effort: S.optionalKey(Effort),
      speed: S.optionalKey(Speed),
    }),
  ),
  merged: S.optionalKey(Merge),
  watchTurn: S.optionalKey(S.Boolean),
  watchOffer: S.optionalKey(S.Boolean),
  threadAccess: ThreadAccess,
  attachments: optionalAttachments,
  pull: S.optionalKey(
    S.Struct({
      repo: S.String,
      number: S.Number,
      head: S.optionalKey(S.String),
    }),
  ),
  factoryPlan: S.optionalKey(FactoryPlan),
  factoryQuestions: S.optionalKey(S.Int),
  approvedReport: S.optionalKey(S.Int),
  stageAnswer: S.optionalKey(
    S.Struct({
      invocation: S.Int,
      required: S.Boolean,
      decisions: S.optionalKey(S.Array(StageDecision)),
    }),
  ),
  hookStatus: S.optionalKey(
    S.Literals(["configured", "passed", "denied", "warning"]),
  ),
  factoryOperation: S.optionalKey(S.Literals(["worker", "route"])),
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
    "steer",
    "error",
    "log",
  ]),
  text: S.String,
  time: S.Number,
  duration: S.Number,
});

export type Entry = typeof Entry.Type;

export const Organization = S.Struct({
  pinned: S.Boolean,
  settled: S.Boolean,
  group: S.String,
});

export const ungrouped = { pinned: false, settled: false, group: "" };

export const promptLimit = 120000;

const turn = {
  threadAccess: ThreadAccess,
  attachments: optionalAttachments,
  prompt: S.String,
  provider: Provider,
  model: S.String,
  effort: S.optionalKey(Effort),
  speed: S.optionalKey(Speed),
};

const queuedFields = { ...turn, resumeToken: S.optionalKey(S.String) };
export const QueuedTurn = S.Struct({ id: S.String, ...queuedFields });

export type QueuedTurn = typeof QueuedTurn.Type;

const FollowUps = S.Struct({
  revision: S.Int,
  paused: S.Boolean,
  items: S.Array(QueuedTurn),
});

export const emptyQueue: typeof FollowUps.Type = {
  revision: 0,
  paused: false,
  items: [],
};

export const SteeringInput = S.TaggedUnion({
  Draft: turn,
  Queued: { item: S.String },
});

export const QueueChange = S.TaggedUnion({
  Now: { item: S.String },
  Add: queuedFields,
  Edit: {
    threadAccess: ThreadAccess,
    item: S.String,
    prompt: S.String,
    attachments: optionalAttachments,
  },
  Move: { item: S.String, position: S.Int },
  Remove: { item: S.String },
  Pause: {},
  Resume: {},
});

export const Control = S.Struct({ token: S.String, busy: S.Boolean });

export const Run = S.Struct({
  evaluation: S.optionalKey(S.String),
  execution: S.optionalKey(S.NullOr(Cursor)),
  nativeSession: S.optionalKey(
    S.NullOr(
      S.Struct({
        id: sessionId,
        account: S.optionalKey(S.String),
        imported: S.optionalKey(S.Boolean),
        points: S.optionalKey(
          S.Array(S.Struct({ request: S.Int, turn: S.String })),
        ),
        forkAt: S.optionalKey(S.String),
        interrupted: S.optionalKey(S.Boolean),
        totals: S.optionalKey(Reading.fields.models),
        owner: S.String,
        provider: S.Literals(["codex", "claude-code"]),
        permission: PermissionMode,
        project: S.String,
        workspace: S.String,
        request: S.Int,
        goalToken: S.String,
      }),
    ),
  ),
  goal: S.optionalKey(S.NullOr(ThreadGoal)),
  rewindReceipt: S.optionalKey(S.String),
  rewindDraft: S.optionalKey(S.NullOr(RewindDraft)),
  permission: S.optionalKey(PermissionMode),
  paired: S.optionalKey(PairedOptions),
  usage: S.optionalKey(S.Array(Reading)),
  sideChat: S.optionalKey(SideChat),
  planText: S.optionalKey(S.String),
  taskChecks: S.optionalKey(S.Record(S.String, S.Boolean)),
  delegation: S.optionalKey(
    S.Struct({ parent: S.String, isolated: S.Boolean }),
  ),
  pendingMerge: S.optionalKey(S.NullOr(Merge)),
  origin: S.optionalKey(Origin),
  workspaceVersion: S.optionalKey(S.String),
  missing: S.optionalKey(S.Boolean),
  requestPolicy: S.optionalKey(RequestPolicy),
  toolRules: S.optionalKey(
    S.Array(
      S.Struct({
        key: S.String,
        description: S.String,
        decision: S.Literals(["allow", "deny"]),
      }),
    ),
  ),
  inPlace: S.optionalKey(S.Boolean),
  folder: S.optionalKey(S.Boolean),
  attention: S.optionalKey(Attention),
  grouping: S.optionalKey(S.NullOr(Grouping)),
  sidebarPosition: S.optionalKey(S.NullOr(SidebarPosition)),
  sidebarVersion: S.optionalKey(S.String),
  triage: S.optionalKey(Triage),
  watches: S.optionalKey(S.Array(Watch)),
  issueLinks: S.optionalKey(IssueLinks),
  pullLinks: S.optionalKey(PullLinks),
  checkoutPull: S.optionalKey(PullCheckout),
  pullActionRevision: S.optionalKey(S.Int),
  checkpoints: S.optionalKey(S.Array(TurnCheckpoint)),
  comparison: S.optionalKey(S.Struct({ id: S.String, ...ModelChoice.fields })),
  questions: S.optionalKey(S.Array(QuestionSet)),
  interruptedQuestions: S.optionalKey(S.Array(QuestionSet)),
  queue: S.optionalKey(FollowUps),
  organization: S.optionalKey(Organization),
  remote: S.optionalKey(
    S.Struct({
      pendingRewind: S.optionalKey(S.String),
      environment: S.String,
      interactive: S.optionalKey(S.Boolean),
      permissionModes: S.optionalKey(S.Array(PermissionMode)),
      files: S.optionalKey(S.Record(S.String, Attachment)),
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
  effort: S.optionalKey(Effort),
  speed: S.optionalKey(Speed),
  branch: S.String,
  cwd: S.String,
  base: S.String,
  status: S.Literals([
    "ready",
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
  archivedAt: S.optionalKey(S.Number),
  factory: Factory,
});

export type Run = typeof Run.Type;

export const State = S.Struct({
  tasks: S.optionalKey(S.Array(Task)),
  machine: S.optionalKey(S.String),
  daily: S.optionalKey(Daily),
  approvals: S.optionalKey(S.Array(Approval)),
  scripts: S.optionalKey(Catalog),
  steering: S.optionalKey(S.Record(S.String, Control)),
  scratch: S.optionalKey(Project),
  threadSettings: ThreadSettings,
  models: ModelSettings,
  environments: S.Array(Environment),
  starter: S.NullOr(Factory),
  pstack: S.optionalKey(Factory),
  defaults: Defaults,
  projects: S.Array(Project),
  runs: S.Array(Run),
  providers: S.Array(S.String),
  managedModes: S.optionalKey(S.Array(PermissionMode)),
  database: S.String,
});

export type State = typeof State.Type;

// Include the virtual scratch destination only in thread pickers and labels.
export function workspaces(state: Pick<State, "projects" | "scratch">) {
  return state.scratch ? [...state.projects, state.scratch] : state.projects;
}

export const Action = S.TaggedUnion({
  CheckRewind: { id: S.String, index: S.Int, version: S.Int },
  Rewind: { id: S.String, token: S.String, files: S.Boolean },
  MarkRead: { targets: S.Array(Visit), read: S.Boolean },
  Sidebar: { targets: S.Array(SidebarTarget), change: SidebarChange },
  UndoSidebar: { tokens: S.Array(S.String) },
  SetPermission: {
    policy: S.optionalKey(RequestPolicy),
    interruptTurn: S.optionalKey(S.Int),
    editRule: S.optionalKey(
      S.Struct({
        key: S.String,
        decision: S.Literals(["ask", "allow", "deny"]),
      }),
    ),
    id: S.String,
    expected: PermissionMode,
    mode: PermissionMode,
  },
  DecidePermission: {
    id: S.String,
    key: S.String,
    choice: PermissionChoice,
    answer: S.optionalKey(S.String),
    remember: S.optionalKey(S.Boolean),
  },
  Plan: {
    id: S.String,
    before: S.String,
    text: S.String.check(S.isMaxLength(120000)),
  },
  TaskCheck: {
    id: S.String,
    index: S.Int,
    time: S.Number,
    item: S.Int,
    checked: S.Boolean,
  },
  Daily: { revision: S.Int, change: DailyChange },
  ThreadSettings: { settings: ThreadSettings },
  AutoSettle: { id: S.String, never: S.Boolean },
  Snooze: { id: S.String, until: S.NullOr(S.Int), after: S.Int },
  PreparePull: {
    original: S.optionalKey(S.Boolean),
    project: S.String,
    revision: S.String,
    pull: PullCheckout,
    pullActionRevision: S.optionalKey(S.Int),
    effort: S.optionalKey(Effort),
    speed: S.optionalKey(Speed),
    provider: Provider,
    model: S.String,
    direct: S.Boolean,
  },
  Models: { revision: S.Int, change: ModelChange },
  StartModels: {
    submissionId,
    factorySelection,
    permission: S.optionalKey(PermissionMode),
    draftGroup: S.optionalKey(S.String),
    project: S.String,
    revision: S.String,
    direct: S.Boolean,
    prompt: S.String,
    attachments: optionalAttachments,
    threadAccess: ThreadAccess,
    models: S.Array(ModelChoice),
  },
  ReplyQuestion: replyFields,
  Steer: {
    id: S.String,
    token: S.String,
    revision: S.Int,
    input: SteeringInput,
  },
  TransferSession: { id: S.String, version: S.Number, environment: S.String },
  RestartSession: { id: S.String, entries: S.Int },
  Goal: { id: S.String, turn: S.Int, token: S.String, prompt: S.String },
  Queue: { id: S.String, revision: S.Int, change: QueueChange },
  Publish: { id: S.String, revision: S.String, publication: Publication },
  Files: { id: S.String, request: FileRequest },
  Git: { id: S.String, request: GitRequest },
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
    permission: S.optionalKey(PermissionMode),
    attachments: optionalAttachments,
    draftGroup: S.optionalKey(S.String),
    project: S.String,
    environment: S.String,
    prompt: S.String,
    provider: Provider,
    model: S.String,
    direct: S.Boolean,
  },
  StartRunner: { token: S.String },
  RefreshRunner: { id: S.String },
  CheckCloud: {
    draftGroup: S.optionalKey(S.String),
    project: S.String,
    repo: S.String,
    prompt: S.String,
  },
  StartCloud: { token: S.String },
  RefreshCloud: { id: S.String },
  AttachHtml: { id: S.String, card: HtmlCard },
  CreateGlobal: { revision: S.String },
  ProjectWorkflow: {
    project: S.String,
    choice: S.NullOr(FactoryPreference),
    revision: S.String,
  },
  SaveDefaults: {
    mode: Mode,
    enabled: S.Boolean,
    text: S.String,
    revision: S.String,
  },
  ReloadDefaults: {},
  FactoryEdit: {
    id: S.String,
    revision: S.String,
    source: S.String,
    save: S.Boolean,
  },
  Delegate: { id: S.String, expected: S.String, isolated: S.Boolean, ...turn },
  SideChat: { id: S.String, expected: S.String, ...turn },
  DeleteSide: { id: S.String, version: S.Number, unused: S.Boolean },
  DeleteScratch: { id: S.String, version: S.Number, archive: S.String },
  MergeBack: { id: S.String, target: S.String, reply: S.Int, token: S.String },
  DiscardMerge: { id: S.String, token: S.String },
  BranchThread: branchRequest,
  MoveThread: { id: S.String, expected: S.String, target: MoveTarget },
  CheckFolder: { id: S.String, expected: S.String },
  Promote: { id: S.String },
  InitializeGit: { project: S.String },
  CreateProject: {
    name: S.String,
    source: S.NullOr(S.String),
    parent: S.optionalKey(S.String),
  },
  Add: { path: S.String, folder: S.optionalKey(S.Boolean) },
  Refresh: { id: S.String, trustRunner: S.optionalKey(S.String) },
  UpdateProject: {
    id: S.String,
    profile: ProjectProfile,
    expected: ProjectProfile,
  },
  RelocateProject: { id: S.String, path: S.String, expected: S.String },
  Remove: { id: S.String, expected: S.String },
  Start: {
    submissionId,
    factorySelection,
    draftShell: S.optionalKey(S.Boolean),
    permission: S.optionalKey(PermissionMode),
    remoteVersion: S.optionalKey(S.Number),
    sideParent: S.optionalKey(S.String),
    effort: S.optionalKey(Effort),
    speed: S.optionalKey(Speed),
    mergeToken: S.optionalKey(S.String),
    workspaceVersion: S.optionalKey(S.String),
    draftGroup: S.optionalKey(S.String),
    threadAccess: ThreadAccess,
    attachments: optionalAttachments,
    direct: S.optionalKey(S.Boolean),
    design: S.optionalKey(DesignScope),
    project: S.String,
    provider: Provider,
    prompt: S.String,
    model: S.String,
    from: S.String,
    revision: S.String,
  },
  RetryFactory: { id: S.String, version: S.Number },
  Answer: {
    id: S.String,
    approve: S.Boolean,
    note: S.String,
    version: S.Number,
  },
  Stop: { id: S.String, turn: S.optionalKey(S.Int) },
  WatchPull: WatchRequest,
  ChangeIssue: {
    id: S.String,
    url: S.String.check(S.isMaxLength(2048)),
    operation: S.Literals(["link", "unlink", "primary"]),
  },
  LinkPull: { id: S.String, pull: PullRef, link: S.Boolean },
  Organize: { id: S.String, organization: Organization },
  Archive: { id: S.String, value: S.Boolean },
  Rename: { id: S.String, title: S.String },
});

export type Action = typeof Action.Type;

export const Reply = S.Struct({
  rewindPlan: S.optionalKey(RewindPlan),
  receipt: S.optionalKey(Receipt),
  batch: S.optionalKey(BatchResult),
  files: S.optionalKey(FileResult),
  git: S.optionalKey(GitReview),
  state: State,
  id: S.String,
  plan: S.optionalKey(CloudPlan),
  remotePlan: S.optionalKey(RemotePlan),
});

export const label = (s: string) =>
  s === "qa"
    ? "QA"
    : s.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase());

export const providerName = (s: string) =>
  ({
    example: "Local demo",
    codex: "Codex",
    copilot: "GitHub Copilot CLI",
    gemini: "Gemini CLI",
    opencode: "OpenCode",
    acp: "ACP agent",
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

export function hasProjectFactory(p: Project) {
  return !p.folder && !!(p.factory || p.factoryProblem);
}

export function runnerTrusted(p: Project) {
  return (
    !p.inherited &&
    !!p.factory?.sketchcastRunner &&
    !!p.factory.runnerScope &&
    p.trustedRunner === p.factory.runnerScope
  );
}

export function localFactoryReady(p: Project) {
  return (
    !p.folder &&
    !!p.factory &&
    (!p.factory.warning || !!p.factory.sketchcastRunner) &&
    permitted(p.factory, "local")
  );
}
