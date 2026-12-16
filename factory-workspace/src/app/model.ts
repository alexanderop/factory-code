import {
  ProjectProfile,
  defaultProfile,
} from "../../shared/projectManagement.ts";
import { RecoverySettings } from "../../shared/recovery.ts";
import {
  IssuePanel,
  IssueResult,
  closedIssue,
} from "../features/issues/state.ts";
import { Panels, Surface } from "../features/workspacePanel/schema.ts";
import { syncSurface } from "../features/workspacePanel/state.ts";
import { emptyPicker } from "../features/projects/state.ts";
import { FolderListing, ProjectIntent } from "../../shared/projectPicker.ts";
import { Outbox, Report, Connected, Pending } from "../../shared/connected.ts";
import { RewindPlan } from "../../shared/rewind.ts";
import {
  PermissionDefaults,
  PermissionMode,
} from "../../shared/permissions.ts";
import {
  ProjectRequest,
  ProjectReply,
  Script,
} from "../../shared/projectActions.ts";
import { ActionEditor, emptyEditor } from "../features/actions/state.ts";
import { RunnerTransfers } from "../../shared/uploads.ts";
import { Answer } from "../../shared/questions.ts";
import { ReplyPreview } from "../../shared/streaming.ts";
import {
  Viewer,
  initialViewer,
  FileLocation,
} from "../features/viewer/state.ts";
import {
  Appearance,
  Editor as ThemeEditor,
  Theme,
  defaults as defaultAppearance,
} from "../features/appearance/state.ts";
import { Prices, Usage, initialUsage } from "../features/usage/state.ts";
import {
  ActivitySettings,
  defaults as activityDefaults,
  Find,
  closedFind,
} from "../features/activity/state.ts";
import {
  preferredFactory,
  selectFactory,
  sourceRevision,
} from "../../shared/factorySelection.ts";
import { FactorySource, workspaces } from "../../shared/contracts.ts";
import {
  Alerts,
  initialAlerts,
  AlertSettings,
  Notice,
} from "../features/notifications/state.ts";
import {
  SidebarLayout,
  defaultLayout,
} from "../features/threads/organization.ts";
import { Receipt, SidebarTarget } from "../../shared/sidebar.ts";
import { defaultThreads } from "../../shared/triage.ts";
import { PullAction, PullRequest, PullReply } from "../../shared/pulls.ts";
import {
  PullState,
  PullStorage,
  Draft,
  PullEdit,
  initialPulls,
  emptyStorage,
} from "../features/pulls/state.ts";
import {
  DiffPreferences,
  DiffFolds,
  defaultDiffs,
  ReviewSelection,
  resetReview,
} from "../features/git/state.ts";
import { activeChoices } from "../features/models/catalog.ts";
import {
  ModelChoice,
  AgentChoice,
  isAcpProvider,
  AcpLookup,
  DiscoveredModel,
  Effort,
  Speed,
  Discovery,
  LocalProvider,
  BatchResult,
  emptyModels,
} from "../../shared/models.ts";
import {
  ContextRequest,
  ContextResult,
  Reference,
} from "../../shared/context.ts";
import {
  initialContext,
  ContextState,
  Trigger,
} from "../features/context/state.ts";

import {
  Attachment,
  Attachments,
  optionalAttachments,
  attachmentFields,
} from "../../shared/uploads.ts";
import { BrowserAction, BrowserInfo } from "../../shared/browser.ts";
import {
  initialPreview,
  Preview,
  PreviewEdit,
} from "../features/browser/state.ts";
import { FileResult, TextFile } from "../../shared/files.ts";
import { GitReview } from "../../shared/git.ts";
import {
  Pane,
  PaneCommand,
  TerminalLayout,
} from "../features/terminal/layout.ts";
import {
  Slot,
  RunningShells,
  ServersRequest,
  ListeningServer,
} from "../../shared/terminal.ts";
import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import {
  Action,
  CloudPlan,
  RemotePlan,
  hasProjectFactory,
  projectFactory,
  permitted,
  Provider,
  Project,
  State,
  Mode,
  Defaults,
  DesignScope,
  Proposal,
} from "../../shared/contracts.ts";

const fields = [
  "discardQuestions",
  "questionChat",
  "expandedGate",
  "sideId",
  "sideSeed",
  "moveProject",
  "moveStamp",
  "modelLabel",
  "modelId",
  "linkProject",
  "panelLink",
  "linkText",
  "incoming",
  "queueText",
  "queueItem",
  "comment",
  "reviewLocation",
  "reviewSource",
  "repoName",
  "repoUrl",
  "pullBase",
  "publicationKind",
  "delegateAgent",
  "delegateMode",
  "delegateTask",
  "delegateModel",
  "pullBody",
  "folder",
  "fileFilter",
  "fileCursor",
  "openPath",
  "sleepTime",
  "sleepDuration",
  "group",
  "gitTab",
  "diffQuery",
  "diffTool",
  "commitMessage",
  "project",
  "thread",
  "draft",
  "path",
  "query",
  "modal",
  "section",
  "detail",
  "model",
  "modelFilter",
  "effortTarget",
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
  "shortcutFilter",
  "recording",
  "html",
  "expanded",
  "codeIndex",
] as const;

const values = {
  sideId: "",
  sideSeed: "",
  moveProject: "",
  moveStamp: "",
  modelLabel: "",
  modelId: "",
  linkProject: "",
  panelLink: "",
  linkText: "",
  incoming: "",
  queueText: "",
  queueItem: "",
  comment: "",
  reviewLocation: "",
  reviewSource: "",
  repoName: "",
  repoUrl: "",
  pullBase: "",
  publicationKind: "Private",
  delegateAgent: "",
  delegateMode: "",
  delegateTask: "",
  delegateModel: "",
  pullBody: "",
  folder: "",
  fileFilter: "",
  fileCursor: "",
  openPath: "",
  sleepTime: "",
  sleepDuration: "",
  group: "",
  gitTab: "Recorded",
  diffQuery: "",
  diffTool: "",
  commitMessage: "",
  project: "",
  thread: "",
  draft: "",
  path: "",
  query: "",
  modal: "",
  section: "Activity",
  detail: "",
  model: "",
  modelFilter: "",
  effortTarget: "",
  title: "",
  error: "",
  filter: "Threads",
  projectFilter: "",
  runner: "local",
  workflow: "factory",
  discardQuestions: "",
  questionChat: "",
  expandedGate: "",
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
  shortcutFilter: "",
  recording: "",
  html: "",
  expanded: "",
  codeIndex: "",
  note: "",
} satisfies Record<(typeof fields)[number], string>;

export const Stash = S.Array(
  S.Struct({
    id: S.String,
    text: S.String,
    time: S.Number,
    attachments: optionalAttachments,
  }),
);

export const ComposerDraft = S.Struct({
  permission: S.optionalKey(PermissionMode),
  created: S.optionalKey(S.Int),
  text: S.String,
  note: S.String,
  commit: S.String,
  launch: S.optionalKey(
    S.Struct({
      source: S.optionalKey(FactorySource),
      direct: S.Boolean,
      models: S.Array(AgentChoice),
    }),
  ),
  attachments: optionalAttachments,
});

export type ComposerDraft = typeof ComposerDraft.Type;

export const Drafts = S.Record(S.String, ComposerDraft);

const transfer = {
  owner: S.String,
  token: S.String,
  name: S.String,
  percent: S.Int,
};

const ThreadForm = S.Struct({
  background: S.optionalKey(S.Boolean),
  recovery: S.optionalKey(RecoverySettings),
  handoffDetails: S.optionalKey(S.Boolean),
  permissions: S.optionalKey(PermissionDefaults),
  revision: S.Int,
  days: S.String,
  presets: S.String,
  keepPulls: S.Boolean,
  onMerge: S.Boolean,
});

export const threadForm = (settings: State["threadSettings"]) => ({
  ...settings,
  days: String(settings.days),
  presets: settings.presets.join(", "),
});

export const FileDraft = S.Struct({
  ...TextFile.fields,
  id: S.String,
  draft: S.String,
  checkout: S.optionalKey(S.String),
  disk: S.optionalKey(TextFile),
});

export function checkoutKey(
  run: Pick<(typeof State.Type.runs)[number], "cwd" | "workspaceVersion">,
) {
  return JSON.stringify([run.cwd, run.workspaceVersion ?? ""]);
}

export const Model = S.Struct({
  managedProject: S.String,
  projectDraft: ProjectProfile,
  originalProfile: ProjectProfile,
  projectReview: S.String,
  issue: IssuePanel,
  chatHistory: S.Struct({
    back: S.Array(S.String),
    forward: S.Array(S.String),
  }),
  recentThreads: S.Array(S.Struct({ id: S.String, at: S.Number })),
  settingTarget: S.String,
  pickerIndex: S.Int,
  pickerTrail: S.Array(
    S.Struct({
      modal: S.String,
      query: S.String,
      path: S.String,
      pickerIndex: S.Int,
    }),
  ),
  completeFolder: S.Boolean,
  projectFolders: S.NullOr(FolderListing),
  actionEditor: ActionEditor,
  markdownRaw: S.String,
  fileJump: S.NullOr(S.Struct({ path: S.String, location: FileLocation })),
  fileReload: S.Int,
  fileIndex: S.Boolean,
  fileSplit: S.Boolean,
  filePreview: S.String,
  viewer: Viewer,
  attachmentViewer: Viewer,
  copiedText: S.String,
  appearance: Appearance,
  systemDark: S.Boolean,
  themeEditor: S.NullOr(ThemeEditor),
  prices: Prices,
  usage: Usage,
  activity: ActivitySettings,
  activityFind: Find,
  questionDrafts: S.Record(S.String, Answer),
  questionPages: S.Record(S.String, S.Int),
  runnerTransfers: RunnerTransfers,
  steeringPending: S.Record(S.String, S.Boolean),
  queuePending: S.Record(S.String, S.Boolean),
  stopping: S.Record(S.String, S.Int),
  streaming: S.Record(S.String, ReplyPreview),
  announce: S.String,
  alerts: Alerts,
  opened: S.Int,
  snapshot: S.Int,
  receipts: S.Array(Receipt),
  layout: SidebarLayout,
  limits: S.Record(S.String, S.Int),
  taskNotice: S.String,
  taskTarget: S.String,
  taskVisit: S.Int,
  awsEpoch: S.Int,
  sidebarNow: S.Number,
  sidebarQuery: S.String,
  sidebarIndex: S.Int,
  folded: S.Record(S.String, S.Boolean),
  viewport: S.Int,
  sidebarPreview: S.NullOr(S.Int),
  arranging: S.Boolean,
  marked: S.Array(S.String),
  anchor: S.String,
  heading: S.String,
  outbox: Outbox,
  report: Report,
  reportBusy: S.Boolean,
  dailyForm: S.Record(S.String, S.String),
  threadForm: ThreadForm,
  pulls: PullState,
  pullStorage: PullStorage,
  context: ContextState,
  draftEpoch: S.Int,
  afterSend: S.NullOr(S.String),
  sendingDraft: S.String,
  effort: Effort,
  speed: Speed,
  acpCatalogs: S.Record(
    S.String,
    S.Struct({
      environment: S.String,
      project: S.String,
      model: S.String,
      loading: S.Boolean,
      warning: S.String,
      models: S.Array(DiscoveredModel),
    }),
  ),
  discovery: S.NullOr(Discovery),
  discovering: S.String,
  discoveryError: S.String,
  comparisons: S.Array(ModelChoice),
  modelProvider: LocalProvider,
  // SAFETY: Each field is mapped once to Schema.String, preserving the complete literal key set.
  ...(Object.fromEntries(fields.map((k) => [k, S.String])) as Record<
    (typeof fields)[number],
    typeof S.String
  >),
  removedFile: S.NullOr(
    S.Struct({ owner: S.String, file: Attachment, index: S.Int }),
  ),
  attachments: Attachments,
  queueAttachments: Attachments,
  uploads: S.Array(S.Struct(transfer)),
  viewing: S.NullOr(S.Struct({ file: Attachment, images: Attachments })),
  fileContent: S.NullOr(S.String),
  preview: Preview,
  branch: S.Struct({ reply: S.NullOr(S.Int), expected: S.String }),
  selection: S.NullOr(S.Struct({ index: S.Int, text: S.String })),
  richText: S.Boolean,
  copied: S.Boolean,
  recall: S.Int,
  stash: Stash,
  followUp: S.Boolean,
  queueCollapsed: S.Boolean,
  queueRevision: S.Int,
  listing: S.String,
  paths: S.Array(S.String),
  fileDatabase: S.String,
  documents: S.Array(FileDraft),
  git: S.NullOr(GitReview),
  cloudPlan: S.NullOr(CloudPlan),
  rewindPlan: S.NullOr(RewindPlan),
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
  drafts: Drafts,
  draftSlot: S.String,
  draftMenu: S.String,
  draftCreated: S.Int,
  draftPermission: S.NullOr(PermissionMode),
  runnerPermission: PermissionMode,
  discards: S.Array(
    S.Struct({
      key: S.String,
      token: S.String,
      expires: S.Int,
      draft: ComposerDraft,
    }),
  ),
  draftGroup: S.String,
  draftFocus: S.String,
  draftDatabase: S.String,
  keys: S.Record(S.String, S.String),
  data: State,
  globalMode: Mode,
  globalEnabled: S.Boolean,
  hostDraft: S.NullOr(
    S.Struct({
      studio: S.Boolean,
      path: S.String,
      prompt: S.String,
      source: S.NullOr(FactorySource),
    }),
  ),
  loaded: S.Boolean,
  online: S.Boolean,
  busy: S.Boolean,
  editors: S.Array(S.String),
  embedded: S.Boolean,
  desktop: S.Boolean,
  mac: S.Boolean,
  narrow: S.Boolean,
  compact: S.Boolean,
  side: S.Boolean,
  mobileSidebar: S.Boolean,
  panels: Panels,
  overlayOpen: S.Boolean,
  detailsOpen: S.Boolean,
  shell: S.Boolean,
  runningShells: RunningShells,
  diffs: DiffPreferences,
  diffFolds: S.NullOr(DiffFolds),
  diffHideMatch: S.Boolean,
  diffFind: S.Boolean,
  diffIndex: S.Int,
  reviewSelection: ReviewSelection,
  shellLarge: S.Boolean,
  shellRight: S.Boolean,
  serversOpen: S.Boolean,
  scanning: S.Boolean,
  workspaceServers: S.NullOr(
    S.Struct({
      id: S.String,
      items: S.Array(ListeningServer),
      error: S.String,
    }),
  ),
  serverList: S.NullOr(
    S.Struct({
      id: S.String,
      slot: Slot,
      items: S.Array(ListeningServer),
      error: S.String,
    }),
  ),
  terminals: S.Record(S.String, TerminalLayout),
  panes: S.Record(S.String, Pane),
  shellFocus: S.Int,
  shellPreview: S.NullOr(TerminalLayout),
  provider: Provider,
});

export type Model = typeof Model.Type;

export const initial: Model = {
  managedProject: "",
  projectDraft: defaultProfile,
  originalProfile: defaultProfile,
  projectReview: "",
  issue: closedIssue,
  chatHistory: { back: [], forward: [] },
  recentThreads: [],
  settingTarget: "",
  ...emptyPicker,
  actionEditor: emptyEditor,
  markdownRaw: "",
  fileReload: 0,
  fileIndex: true,
  fileSplit: false,
  filePreview: "",
  fileJump: null,
  viewer: initialViewer(),
  attachmentViewer: initialViewer(),
  copiedText: "",
  appearance: defaultAppearance,
  systemDark: true,
  themeEditor: null,
  prices: [],
  usage: initialUsage,
  activity: activityDefaults,
  activityFind: closedFind,
  questionDrafts: {},
  questionPages: {},
  runnerTransfers: [],
  steeringPending: {},
  queuePending: {},
  stopping: {},
  streaming: {},
  announce: "",
  alerts: initialAlerts,
  opened: 0,
  snapshot: 0,
  receipts: [],
  layout: defaultLayout,
  limits: {},
  taskNotice: "",
  taskTarget: "",
  taskVisit: 0,
  awsEpoch: 0,
  sidebarNow: 0,
  sidebarQuery: "",
  sidebarIndex: 0,
  folded: {},
  viewport: 1280,
  sidebarPreview: null,
  arranging: false,
  marked: [],
  anchor: "",
  heading: "",
  dailyForm: {},
  outbox: [],
  report: [],
  reportBusy: false,
  threadForm: threadForm(defaultThreads),
  pulls: initialPulls,
  pullStorage: emptyStorage,
  ...values,
  draftEpoch: 0,
  afterSend: null,
  sendingDraft: "",
  speed: "",
  effort: "",
  acpCatalogs: {},
  discovery: null,
  discovering: "",
  discoveryError: "",
  comparisons: [],
  modelProvider: "codex",
  removedFile: null,
  attachments: [],
  queueAttachments: [],
  uploads: [],
  viewing: null,
  fileContent: null,
  preview: initialPreview,
  branch: { reply: null, expected: "" },
  selection: null,
  richText: true,
  context: initialContext,
  copied: false,
  recall: -1,
  stash: [],
  followUp: false,
  queueCollapsed: false,
  queueRevision: 0,
  fileDatabase: "",
  documents: [],
  listing: "",
  paths: [],
  git: null,
  cloudPlan: null,
  rewindPlan: null,
  remotePlan: null,
  drafts: {},
  draftSlot: "",
  draftMenu: "",
  draftCreated: 0,
  draftPermission: null,
  runnerPermission: "standard",
  discards: [],
  draftGroup: "",
  draftFocus: "",
  draftDatabase: "",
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
    models: emptyModels,
    threadSettings: defaultThreads,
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
  hostDraft: null,
  loaded: false,
  online: false,
  busy: false,
  editors: [],
  embedded: false,
  desktop: false,
  mac: false,
  narrow: false,
  compact: false,
  side: true,
  mobileSidebar: false,
  panels: {},
  overlayOpen: false,
  detailsOpen: false,
  shell: false,
  runningShells: [],
  diffs: defaultDiffs,
  diffFolds: null,
  diffHideMatch: false,
  diffFind: false,
  diffIndex: 0,
  reviewSelection: null,
  shellLarge: false,
  shellRight: false,
  serversOpen: false,
  scanning: false,
  workspaceServers: null,
  serverList: null,
  terminals: {},
  panes: {},
  shellFocus: 0,
  shellPreview: null,
  provider: "factory",
};

export const Msg = UiSchema.TaggedEnum({
  HostDraft: {
    studio: S.Boolean,
    path: S.String,
    prompt: S.String,
    source: S.NullOr(FactorySource),
  },
  HideTaskNotice: { id: S.String },
  OpenTask: { id: S.String },
  DismissTask: { id: S.String },
  TaskDismissed: { error: S.String },
  AwsRevoked: {},
  AwsQuote: { id: S.String, text: S.String, inline: S.optionalKey(S.Boolean) },
  ShowIssue: { url: S.String },
  IssueView: {
    mode: S.Literals(["pin", "comments", "description", "refresh", "draft"]),
  },
  IssueLoaded: { result: IssueResult },
  ProjectFolders: { listing: FolderListing },
  CompleteFolder: {},
  BackPicker: {},
  SidebarTime: { now: S.Number },
  SearchSidebar: { query: S.String, index: S.Int },
  FocusPicker: { index: S.Int },
  ManageProject: {
    id: S.String,
    page: S.Literals([
      "Project menu",
      "Projects",
      "Remove project",
      "Reassign folder",
      "Worktrees",
      "Models",
      "Threads",
      "Studio",
    ]),
  },
  ProjectDraft: { profile: ProjectProfile },
  PickProject: { id: S.String },
  PinProject: { id: S.String },
  ReviewProject: { intent: ProjectIntent },
  OpenActions: { project: S.String, create: S.optionalKey(S.Boolean) },
  Details: { open: S.Boolean },
  OpenSurface: { tab: Surface, add: S.optionalKey(S.Boolean) },
  CloseSurface: { tab: Surface },
  MoveSurface: { tab: Surface, to: Surface },
  MaximizePanel: {},
  PanelWidth: { width: S.Int },
  EditScript: { form: Script, remove: S.Boolean },
  ScriptRequest: { request: ProjectRequest },
  ScriptResult: {
    project: S.String,
    reply: S.NullOr(ProjectReply),
    error: S.String,
  },
  SaveScripts: {
    mode: S.Literals(["edit", "remove", "import", "up", "down"]),
    id: S.String,
  },
  ActionShell: { slot: Slot },
  Branch: { id: S.String, reply: S.NullOr(S.Int) },
  NewSide: { quote: S.String },
  ShowSide: { id: S.String, main: S.Boolean },
  SideText: { id: S.String, text: S.String },
  AddSide: { id: S.String },
  OpenMove: {
    id: S.String,
    project: S.optionalKey(S.String),
    folder: S.optionalKey(S.Boolean),
  },
  AlertMode: { settings: AlertSettings },
  AlertSaved: { settings: AlertSettings, error: S.String },
  AlertError: { error: S.String },
  AlertTest: {},
  Notice: { notice: Notice },
  DismissNotice: { key: S.String },
  OpenNotice: { id: S.String },
  Pulls: {
    prompt: S.optionalKey(S.String),
    project: S.optionalKey(S.String),
    action: PullAction,
    repo: S.String,
    query: S.optionalKey(S.String),
  },
  PullDone: {
    request: PullRequest,
    reply: S.NullOr(PullReply),
    error: S.String,
  },
  PullMenu: { url: S.String, watch: S.optionalKey(S.Boolean) },
  PullEdit: { patch: PullEdit, modal: S.optionalKey(S.String) },
  PullDraft: { draft: S.NullOr(Draft) },
  ReviewURL: { value: S.String },
  PullView: { name: S.String, remove: S.Boolean },
  PullStored: { error: S.String },
  FindContext: { trigger: S.NullOr(Trigger) },
  OpenCommand: { value: S.String },
  ContextReceived: {
    query: ContextRequest,
    result: S.NullOr(ContextResult),
    error: S.String,
  },
  MoveContext: { index: S.Int },
  InspectContext: { ref: Reference },
  DropOnThread: { id: S.String },
  UploadFolder: { owner: S.String, path: S.String, error: S.String },
  InsertPrompt: {
    text: S.String,
    owner: S.optionalKey(S.String),
    replace: S.optionalKey(S.Boolean),
  },
  UndoAttachment: {},
  UploadProgress: transfer,
  UploadDone: { token: S.String, file: S.NullOr(Attachment), error: S.String },
  QuestionPage: { key: S.String, index: S.Int },
  QuestionChoice: { key: S.String, index: S.Int, multiple: S.Boolean },
  QuestionText: { key: S.String, text: S.String },
  Detach: { id: S.String, queue: S.Union([S.Boolean, S.String]) },
  ViewAttachment: { file: Attachment, images: Attachments },
  CompareFile: { path: S.String },
  ComparedFile: { id: S.String, file: TextFile },
  ListedFiles: { id: S.String, paths: S.Array(S.String), error: S.String },
  FileContent: { id: S.String, text: S.NullOr(S.String) },
  ToggleRichText: {},
  Appearance: { appearance: Appearance },
  AppearanceSync: { appearance: Appearance, systemDark: S.Boolean },
  SystemAppearance: { dark: S.Boolean },
  AppearanceSaved: { error: S.String },
  ThemeSaved: { appearance: Appearance },
  EditTheme: { editor: S.NullOr(ThemeEditor) },
  ImportTheme: { source: S.String },
  CommitTheme: { editor: ThemeEditor, id: S.String },
  RemoveTheme: { original: Theme },
  Usage: { usage: Usage },
  UsageKey: { key: S.String },
  Price: { remove: S.Boolean },
  ImportPrices: {},
  PricesSaved: { prices: Prices, error: S.String },
  ActivitySettings: { settings: ActivitySettings },
  ActivitySaved: { settings: ActivitySettings, error: S.String },
  ActivityFind: { find: Find },
  RichTextChanged: { enabled: S.Boolean, error: S.String },
  Connect: { request: Connected },
  Reported: { rows: Report, error: S.String },
  StageOffline: { item: Pending },
  FlushItem: { item: Pending, discard: S.Boolean },
  SyncOutbox: { items: Outbox },
  OutboxSaved: { items: Outbox, error: S.String },
  DailyForm: { values: S.Record(S.String, S.String) },
  Set: {
    key: S.Literals(fields),
    value: S.String,
    settingTarget: S.optionalKey(S.String),
  },
  Discover: { refresh: S.Boolean, acp: S.optionalKey(AcpLookup) },
  Discovered: {
    acp: S.optionalKey(AcpLookup),
    project: S.optionalKey(S.String),
    environment: S.String,
    result: S.NullOr(Discovery),
    error: S.String,
  },
  ToggleFast: { choice: ModelChoice },
  Reasoning: { choice: AgentChoice, effort: Effort },
  PickModel: { choice: ModelChoice, multiple: S.Boolean },
  ModelForm: { provider: LocalProvider, model: S.String, name: S.String },
  Provider: { provider: Provider, model: S.optionalKey(S.String) },
  Target: { id: S.String },
  Workflow: { value: S.String },
  Configure: { id: S.String },
  TransferProgress: { items: RunnerTransfers },
  CancelTransfer: { token: S.String },
  CancelResult: { error: S.String },
  StreamReply: { frame: ReplyPreview },
  Live: { state: State, stored: S.optionalKey(Drafts) },
  OpenDraft: { key: S.String },
  BlankDraft: {},
  DraftMenu: { key: S.String },
  DraftError: { message: S.String },
  DiscardDraft: { key: S.String },
  SyncDraft: {
    key: S.String,
    draft: S.NullOr(ComposerDraft),
    conflict: S.Boolean,
  },
  Lost: {},
  Toggle: {
    key: S.Literals([
      "side",
      "panel",
      "shellLarge",
      "shellRight",
      "serversOpen",
      "queueCollapsed",
      "followUp",
      "fileSplit",
      "fileIndex",
    ]),
  },
  DesktopWindow: { kind: S.Literals(["tab", "float", "update"]) },
  OpenInBrowser: { url: S.String },
  PreviewEdit: { patch: PreviewEdit },
  Preview: { action: BrowserAction },
  PreviewDone: {
    id: S.String,
    action: BrowserAction,
    info: BrowserInfo,
    text: S.String,
  },
  PreviewFrame: { id: S.String, info: BrowserInfo },
  PreviewError: { id: S.String, message: S.String },
  QuoteSelection: { index: S.Int, text: S.String },
  Cite: { index: S.Int },
  SetDiffs: { options: DiffPreferences },
  FoldDiff: { folds: DiffFolds, hideMatch: S.Boolean },
  DiffsSaved: { error: S.String },
  FindDiff: { open: S.Boolean },
  StepDiff: { index: S.Int },
  ReviewSelection: { selection: ReviewSelection },
  OpenWorkingFile: {
    terminal: S.optionalKey(
      S.Struct({ id: S.String, slot: Slot, root: S.String }),
    ),
    path: S.String,
    location: S.optionalKey(S.NullOr(FileLocation)),
  },
  JumpDone: { path: S.String },
  ReviewLine: { location: S.String, source: S.String },
  AddComment: {},
  DiscardFile: { id: S.String, path: S.String, revision: S.String },
  EditFile: { path: S.String, text: S.String },
  Mention: { path: S.String },
  Shell: { id: S.String, slot: Slot, command: PaneCommand },
  QuickGit: { branches: S.Boolean },
  Servers: ServersRequest.fields,
  Listeners: {
    id: S.String,
    slot: S.NullOr(Slot),
    items: S.Array(ListeningServer),
    error: S.String,
  },
  ShellList: { items: RunningShells },
  ShellSaved: { error: S.String },
  ShellSize: {
    id: S.String,
    group: S.String,
    index: S.Int,
    value: S.NullOr(S.Int),
    commit: S.Boolean,
  },
  ShellSelection: { id: S.String, slot: Slot, epoch: S.Int, text: S.String },
  ShellVisit: { id: S.String, url: S.String },
  AddTerminal: {},
  ShellEnded: { id: S.String, slot: Slot, epoch: S.Int, message: S.String },
  Viewport: { key: S.Literals(["narrow", "compact"]), matches: S.Boolean },
  KeysSaved: { keys: S.Record(S.String, S.String) },
  KeysFailed: {},
  Editors: { items: S.Array(S.String), preferred: S.String },
  Native: {
    id: S.String,
    terminal: S.Boolean,
    editor: S.optionalKey(S.String),
  },
  Filter: { project: S.String, filter: S.String },
  Edit: {},
  CopyPStack: { global: S.Boolean },
  EditLocal: {},
  EditGlobal: {},
  OpenProposal: { proposal: Proposal },
  Design: { scope: DesignScope, idea: S.optionalKey(S.String) },
  Trace: { trail: S.Array(S.Number) },
  Insert: { from: S.String },
  Shortcut: { command: S.String },
  Key: { chord: S.String },
  ResetKey: { id: S.String },
  ResetKeys: {},
  Mode: { mode: Mode },
  ToggleInstructions: {},
  ChangeSource: { source: S.String, stage: S.optionalKey(S.String) },
  ResetSource: {},
  Select: {
    id: S.String,
    match: S.optionalKey(S.Struct({ entry: S.Int, query: S.String })),
  },
  FactoryDraft: {},
  New: {
    id: S.String,
    group: S.optionalKey(S.String),
    github: S.optionalKey(S.Boolean),
  },
  Submit: { background: S.Boolean },
  Enqueue: { mode: S.optionalKey(S.Literals(["Queue", "Steer", "opposite"])) },
  TurnResult: {
    action: S.Union([Action.cases.Queue, Action.cases.Stop]),
    error: S.String,
  },
  Steered: {
    action: S.Union([Action.cases.Steer, Action.cases.ReplyQuestion]),
    error: S.String,
  },
  CopyText: { key: S.String, text: S.String },
  CopiedText: { key: S.String, error: S.String },
  MarkdownRaw: { scope: S.String },
  FilePreview: { scope: S.String },
  Viewer: { viewer: Viewer },
  CopyLink: {
    kind: S.Literals(["prompt", "project", "thread", "threadDraft", "pull"]),
    text: S.String,
  },
  LinkReady: { url: S.String, copied: S.Boolean },
  ReceiveLink: { link: S.String },
  OpenLinkedDraft: { thread: S.optionalKey(S.String) },
  EditQueued: { item: S.String },
  RecoverQueued: {},
  Recall: { older: S.Boolean },
  PrepareSession: { command: S.Literals(["/compact", "/clear"]) },
  RecoverPrompt: {},
  StashPrompt: {},
  DeleteStash: { id: S.String },
  RestorePrompt: { id: S.String },
  StashChanged: { stash: Stash },
  StashSaved: {
    attachments: Attachments,
    stash: Stash,
    thread: S.String,
    project: S.String,
    text: S.String,
  },
  ThreadForm: { form: ThreadForm },
  DraftPermission: { mode: PermissionMode },
  Sleep: {
    id: S.String,
    after: S.Int,
    preset: S.String,
    targets: S.optionalKey(S.Array(SidebarTarget)),
  },
  Send: { action: Action },
  Fold: { key: S.String, collapsed: S.Boolean },
  SidebarSaved: {
    error: S.String,
    folded: S.Record(S.String, S.Boolean),
    pinnedProjects: S.optionalKey(S.Array(S.String)),
  },
  Layout: { layout: SidebarLayout },
  ShowMore: { key: S.String },
  UndoExpired: { token: S.String },
  Mark: { id: S.String, range: S.Boolean },
  OpenGroup: { heading: S.String, id: S.String },
  ResizeSidebar: { width: S.NullOr(S.Int), commit: S.Boolean },
  WindowWidth: { width: S.Int },
  ArrangeMode: {},
  Sweep: { ids: S.Array(S.String), action: S.String },
  DropGroup: {
    id: S.String,
    heading: S.String,
    source: S.String,
    anchor: S.String,
    after: S.Boolean,
  },
  Done: {
    addedProject: S.optionalKey(S.NullOr(Project)),
    rewindPlan: S.optionalKey(S.NullOr(RewindPlan)),
    receipt: S.NullOr(Receipt),
    batch: S.NullOr(BatchResult),
    files: S.NullOr(FileResult),
    git: S.NullOr(GitReview),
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

export const baseProject = (m: Model) =>
  workspaces(m.data).find(
    (p) => p.id === (selected(m)?.project || m.project),
  ) ??
  m.data.projects.find((item) => !item.profile?.archived) ??
  m.data.scratch ??
  m.data.projects[0];

const isSource = S.is(FactorySource);

export function projectOf(m: Model) {
  const p = baseProject(m);

  if (!p || p.folder || m.thread || m.runner !== "local") return p;

  if (isSource(m.workflow))
    return selectFactory(p, m.data.defaults, m.data.pstack, m.workflow);

  return p;
}

export function launchFactory(m: Model) {
  if (m.thread || m.runner !== "local" || !isSource(m.workflow)) return {};

  return {
    factorySelection: {
      source: m.workflow,
      revision: sourceRevision(
        baseProject(m),
        m.data.defaults,
        m.workflow,
        m.data.pstack,
      ),
    },
  };
}

export function studioTarget(m: Model) {
  const p = projectOf(m),
    d = m.data.defaults;

  const global = m.section === "Global Studio";
  const factory = global ? d.factory : p.inherited ? p.localFactory : p.factory;

  const id = global ? "global" : p.id;
  const copy = m.edits.some((e) => e.id === id && e.revision === "new-pstack");

  return {
    id,
    name: global ? "Global defaults" : p.name,
    factory: copy ? (m.data.pstack ?? null) : (factory ?? m.data.starter),
    revision: copy
      ? "new-pstack"
      : !factory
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

export function draftId(project: string, group: string, slot = "") {
  return (
    (slot ? "slot/" + slot + "/" : "") +
    "new/" +
    project +
    (group ? "/group/" + group : "")
  );
}

export function activeDraft(
  m: Pick<Model, "thread" | "project" | "draftGroup" | "draftSlot">,
) {
  return m.thread || draftId(m.project, m.draftGroup, m.draftSlot);
}

export function draftAddress(key: string) {
  const match = /^(?:slot\/([\w-]+)\/)?new\/([^/]+)(?:\/group\/(.+))?$/.exec(
    key,
  );

  if (!match) return;

  return { slot: match[1] ?? "", project: match[2], group: match[3] ?? "" };
}

export function draftFields(m: Model) {
  if (m.draftGroup) return { draftGroup: m.draftGroup };

  return {};
}

export function currentDrafts(
  m: Pick<
    Model,
    | "drafts"
    | "draftSlot"
    | "draftCreated"
    | "draftPermission"
    | "draftGroup"
    | "provider"
    | "model"
    | "effort"
    | "speed"
    | "comparisons"
    | "runner"
    | "workflow"
    | "thread"
    | "project"
    | "draft"
    | "note"
    | "commitMessage"
    | "attachments"
  >,
) {
  const drafts = { ...m.drafts };
  const previous = activeDraft(m);

  if (m.attachments.length || m.draft || m.note || m.commitMessage) {
    const permission =
      !m.thread && m.draftPermission ? { permission: m.draftPermission } : {};

    const draft = {
      ...permission,
      created: m.draftCreated || drafts[previous]?.created || Date.now(),
      ...attachmentFields(m.attachments),
      text: m.draft,
      note: m.note,
      commit: m.commitMessage,
    };

    const models = activeChoices(m);
    drafts[previous] =
      (!m.thread || m.draft || m.attachments.length) &&
      m.runner === "local" &&
      (models.length || isSource(m.workflow))
        ? {
            ...draft,
            launch: {
              direct: m.workflow === "direct" || isAcpProvider(m.provider),
              models,
              ...(isSource(m.workflow) ? { source: m.workflow } : undefined),
            },
          }
        : draft;
  } else delete drafts[previous];

  return drafts;
}

// Empty composers are transient. Leaving one should not add an extra stop.
export function rememberChat(m: Model, stack: readonly string[]) {
  const key = activeDraft(m);

  return (m.thread || m.draft.trim() || m.attachments.length) &&
    key !== stack[0]
    ? [key, ...stack.slice(0, 49)]
    : stack;
}

export function choose(
  m: Model,
  id: string,
  newProject = m.project,
  draftGroup = "",
  draftSlot = "",
): Model {
  const run = m.data.runs.find((r) => r.id === id);
  const drafts = currentDrafts(m);
  const destination = id || draftId(newProject, draftGroup, draftSlot);
  const pending = drafts[destination];

  const agent =
    run && !run.remote && !run.cloud && run.provider !== "example"
      ? (pending?.launch?.models[0] ?? run)
      : run;

  return syncSurface({
    ...m,
    overlayOpen: false,
    taskTarget: "",
    detailsOpen: false,
    sidebarQuery: "",
    sidebarIndex: 0,
    runner: "local",
    runnerPermission: "standard",
    cloudPlan: null,
    remotePlan: null,
    rewindPlan: null,
    thread: id,
    issue: m.issue.pinned
      ? { ...closedIssue, open: true, pinned: true }
      : closedIssue,
    sideId: id === m.thread ? m.sideId : "",
    panelLink: id === m.thread ? m.panelLink : "",
    delegateMode: run?.folder ? "shared" : "isolated",
    delegateAgent:
      run?.provider === "claude-code" || !m.data.providers.includes("codex")
        ? "claude-code"
        : "codex",
    delegateTask: "",
    delegateModel: "",
    sideSeed: "",
    opened: m.opened + 1,
    chatHistory:
      destination === activeDraft(m)
        ? m.chatHistory
        : { back: rememberChat(m, m.chatHistory.back), forward: [] },
    recentThreads:
      run && !run.sideChat && !run.archived && id !== m.thread
        ? [
            { id, at: Date.now() },
            ...m.recentThreads.filter((item) => item.id !== id),
          ].slice(0, 12)
        : m.recentThreads,
    announce: run?.status === "running" ? "Working" : "",
    activityFind: closedFind,
    draftGroup,
    draftSlot,
    draftCreated: pending?.created ?? Date.now(),
    draftPermission: id ? null : (pending?.permission ?? null),
    arranging: false,
    marked: [],
    anchor: "",
    heading: "",
    afterSend: null,
    comparisons: [],
    context: initialContext,
    pulls: m.pulls.prompt ? { ...m.pulls, prompt: "" } : m.pulls,
    selection: null,
    recall: -1,
    followUp: false,
    queueText: "",
    queueItem: "",
    queueCollapsed: id === m.thread && m.queueCollapsed,
    queueRevision: 0,
    preview: id === m.thread ? m.preview : initialPreview,
    pullBody: "",
    pullBase: "",
    paths: [],
    openPath: "",
    folder: "",
    fileFilter: "",
    fileCursor: "",
    provider: agent?.provider ?? m.provider,
    model: agent?.model ?? m.model,
    speed: agent ? (agent.speed ?? "") : m.speed,
    effort: agent ? (agent.effort ?? "") : m.effort,
    git: null,
    gitTab: "Recorded",
    diffTool: "",
    ...resetReview,
    commitMessage: pending?.commit ?? "",
    shell: false,
    shellLarge: false,
    shellRight: false,
    serversOpen: false,
    scanning: false,
    workspaceServers: null,
    serverList: null,
    panes: {},
    shellPreview: null,
    expanded: "",
    codeIndex: "",
    html: "",
    recording: "",
    project: run?.project ?? newProject,
    modal: "",
    drafts,
    removedFile: null,
    attachments: pending?.attachments ?? [],
    queueAttachments: [],
    viewing: null,
    fileContent: null,
    fileIndex: true,
    filePreview: "",
    fileJump: null,
    viewer: initialViewer(),
    draft: pending?.text ?? "",
    note: pending?.note ?? "",
    detail: "",
    query: "",
    error: "",
    section: "Activity",
    mobileSidebar: false,
  });
}

export function dropScratchHistory(m: Model, id: string): Model {
  const drafts = { ...m.drafts };
  delete drafts[id];

  const next = {
    ...m,
    drafts,
    documents: m.documents.filter((d) => d.id !== id),
    receipts: m.receipts.filter((r) => !r.ids.includes(id)),
  };

  return m.thread === id
    ? fresh(
        { ...next, draft: "", note: "", attachments: [], commitMessage: "" },
        m.project,
      )
    : next;
}

export function fresh(m: Model, id: string, group = "", slot = ""): Model {
  const p =
    workspaces(m.data).find((p) => p.id === id) ??
    m.data.projects.find((item) => !item.profile?.archived) ??
    m.data.scratch;

  const project = p?.id ?? id;
  const base = choose(m, "", project, group, slot);

  return {
    ...base,
    project,
    ...draftMode(m, project, base.drafts[draftId(project, group, slot)]),
    filter: "Threads",
    projectFilter: m.projectFilter === project ? project : "",
  };
}

export function draftMode(
  m: Model,
  project: string,
  pending: ComposerDraft | undefined,
) {
  const p = workspaces(m.data).find((p) => p.id === project);
  const draft = pending?.launch;
  const [first, ...comparisons] = draft?.models ?? [];

  const source =
    p && !p.folder
      ? draft
        ? draft.source
        : preferredFactory(p, m.data.defaults)
      : undefined;

  const factory = !!p && hasProjectFactory(p);
  const direct = draft?.direct || source === "direct";
  const workflow = direct ? "direct" : (source ?? "factory");

  if (!direct && !source && p?.factory?.sketchcastRunner)
    return modeFor(m, true, undefined, project);

  if (first && (direct || source || factory))
    return {
      workflow,
      provider: first.provider,
      model: first.model,
      effort: first.effort ?? "",
      speed: first.speed ?? "",
      comparisons:
        p?.folder || isAcpProvider(first.provider)
          ? []
          : comparisons.filter(S.is(ModelChoice)),
    };

  if (!source) return modeFor(m, !direct && factory, undefined, project);

  if (source === "direct" || (source === "pstack" && !draft)) {
    const agent = modeFor(m, false, undefined, project);

    if (
      source === "direct" ||
      agent.provider === "codex" ||
      agent.provider === "claude-code"
    )
      return { ...agent, workflow };
  }

  return { ...modeFor(m, true, undefined, project), workflow };
}

export function modeFor(
  m: Model,
  factory: boolean,
  remoteProviders?: readonly string[],
  project = m.project,
): Pick<
  Model,
  "workflow" | "provider" | "model" | "effort" | "speed" | "comparisons"
> {
  const providers = remoteProviders ?? m.data.providers;

  if (!factory && !remoteProviders) {
    const preferred = m.data.models.defaults.find(
      (d) => d.project === project && providers.includes(d.provider),
    );

    if (preferred)
      return {
        workflow: "direct",
        provider: preferred.provider,
        model: preferred.model,
        speed: "",
        effort: preferred.effort ?? "",
        comparisons: [],
      };

    const previous = m.data.runs.find(
      (r) =>
        !r.sideChat &&
        !r.design &&
        !r.remote &&
        !r.cloud &&
        !r.factory.path &&
        providers.includes(r.provider),
    );

    if (previous)
      return {
        workflow: "direct",
        comparisons: [],
        provider: previous.provider,
        model: previous.model,
        speed: "",
        effort: previous.effort ?? "",
      };
  }

  return {
    workflow: factory ? "factory" : "direct",
    comparisons: [],
    provider: factory
      ? "factory"
      : providers.includes("codex") || !providers.length
        ? "codex"
        : providers.includes("claude-code")
          ? "claude-code"
          : (Provider.literals.find((id) => providers.includes(id)) ?? "codex"),
    model: "",
    speed: "",
    effort: "",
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
      (m.runner === "local" ? !hasProjectFactory(p) : !projectFactory(p)))
  );
}
