import type { IssueSnapshot, AgentIssue } from "../shared/issues.ts";
import type { SnapshotWrite } from "./features/runs/linkedIssues.ts";
import type { Detail } from "../shared/activity.ts";
import type { PullCheckout, AgentPull } from "../shared/pulls.ts";
import type { ModelSettings } from "../shared/models.ts";
import type { Transcript } from "../shared/context.ts";
import type { Attachments } from "../shared/uploads.ts";
import type { FileRequest, FileResult } from "../shared/files.ts";
import type { Snapshot, GitRequest, GitReview } from "../shared/git.ts";
import type { Schema as S } from "effect";
import type {
  Action,
  Defaults,
  FactoryPlan,
  Environment,
  HtmlCard,
  Preferences,
  Project,
  Proposal,
  Run,
  Stage,
  State,
  Worker,
} from "../shared/contracts.ts";
import type { RunnerRequest } from "../shared/runner.ts";

export interface Store {
  readonly saveTask: (task: import("../shared/tasks.ts").Task) => void;
  readonly dismissTask: (id: string) => void;
  readonly designBook: (project: string) => import("../shared/design.ts").Book;
  readonly saveDesign: (
    project: string,
    book: import("../shared/design.ts").Book,
  ) => void;
  readonly state: () => State;
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: (id: string) => Run;
  readonly save: (run: Run, issue?: SnapshotWrite) => void;
  readonly issueSnapshot: (id: string, url: string) => IssueSnapshot | null;
  readonly rewind: (before: Run, after: Run) => void;
  readonly saveAll: (runs: readonly Run[], project?: Project) => void;
  readonly put: (project: Project, trustRunner?: boolean) => void;
  readonly setProjectProfile: (
    id: string,
    profile: import("../shared/projectManagement.ts").ProjectProfile,
  ) => void;
  readonly remove: (id: string) => void;
  readonly deleteSide: (id: string) => void;
  readonly deleteScratch: (id: string) => void;
  readonly currentDefaults: () => Defaults;
  readonly reloadDefaults: (prefs?: Preferences) => void;
  readonly setDaily: (daily: import("../shared/daily.ts").Daily) => void;
  readonly setThreadSettings: (settings: State["threadSettings"]) => void;
  readonly setScripts: (
    catalog: import("../shared/projectActions.ts").Catalog,
  ) => void;
  readonly setModels: (models: ModelSettings) => void;
  readonly setEnvironments: (environments: readonly Environment[]) => void;
}

export type Inspect = (
  id: string,
  path: string,
  example?: boolean,
  folder?: boolean,
) => Project;

export interface ProjectFiles {
  readonly cleanWorktree: (run: Run) => void;
  readonly exportSession: (
    run: Run,
  ) => import("../shared/sessionTransfer.ts").SessionArchive;
  readonly prepareSession: (
    archive: import("../shared/sessionTransfer.ts").SessionArchive,
  ) => (run: Run) => Run;
  readonly scratch: (defaults: Defaults) => Project;
  readonly plainProject: (path: string) => Project;
  readonly openFolder: (p: Project, id: string, prompt: string) => string;
  readonly destinationFolder: (
    dir: string,
    id: string,
  ) => { project: Project; base: string };
  readonly promote: (run: Run) => { project: Project; base: string };
  readonly initializeGit: (project: Project) => {
    project: Project;
    base: string;
  };
  readonly checkoutOriginal: (
    project: Project,
    id: string,
    base: string,
  ) => Pick<Run, "cwd" | "branch" | "base" | "inPlace">;
  readonly preparePull: (
    cwd: string,
    pull: PullCheckout,
    github: GitHubApi,
  ) => Promise<string>;
  readonly syncPull: (
    cwd: string,
    pull: PullCheckout,
    api: GitHubApi,
    revision: string,
  ) => Promise<string>;
  readonly checkPullPush: (
    cwd: string,
    pull: PullCheckout,
    sha: string,
    github: GitHubApi,
    fork?: string,
  ) => Promise<void>;
  readonly verifyUploads: (files: Attachments) => readonly string[];
  readonly createProject: (
    name: string,
    source: string | null,
    parent?: string,
  ) => Promise<Project>;
  readonly worktreeFiles: (
    cwd: string,
    request: FileRequest,
    folder?: boolean,
  ) => FileResult;
  readonly fastForward: (
    cwd: string,
    branch: string,
    revision: string,
  ) => Promise<string>;
  readonly connectOrigin: (cwd: string, destination: string) => void;
  readonly push: (
    cwd: string,
    sha: string,
    branch: string,
    fork?: string,
  ) => Promise<void>;
  readonly review: (run: Run, request: GitRequest) => GitReview;
  readonly inspect: Inspect;
  readonly resolvePath: (input: string) => string;
  readonly checkout: (
    project: Project,
    id: string,
    base?: string,
    options?: import("../shared/daily.ts").WorkspaceSettings,
  ) => Pick<Run, "cwd" | "branch" | "base">;
  readonly effective: (
    project: Project,
    defaults: Defaults,
  ) => { project: Project; instructions: string };
  readonly createGlobal: (current: Defaults) => void;
  readonly writeInstructions: (current: Defaults, text: string) => void;
  readonly editFactory: (
    root: string,
    draft: Extract<Action, { _tag: "FactoryEdit" }>,
  ) => void;
}

export type SteerFile = {
  readonly name: string;
  readonly type: string;
  readonly path: string;
  readonly size: number;
};

export type Steer = (
  text: string,
  files: readonly SteerFile[],
) => Promise<void>;

export type Replies = readonly {
  values: readonly string[];
  files: readonly SteerFile[];
}[];

export type Ask = (
  items: readonly import("../shared/questions.ts").QuestionItem[],
  reply?: (answers: Replies | null) => Promise<void>,
  optional?: boolean,
) => { readonly close: () => void; readonly receipt: string };

export type RequestPermission = (
  detail: import("../shared/permissions.ts").PermissionDetail,
  reply: (
    choice: import("../shared/permissions.ts").PermissionChoice,
    answer?: string,
  ) => void,
) => () => void;

export type AgentControl = {
  readonly designBook?: import("../shared/design.ts").Book | undefined;
  readonly started?: (pid: number) => void;
  readonly onCompacted?: () => void;
  readonly summarizing?: boolean;
  readonly handoffDetails?: boolean;
  readonly permission?: RequestPermission | undefined;
  readonly ask?: Ask | undefined;
  readonly nativeSessions?: boolean;
  readonly streamCodex: boolean;
  readonly steerClaude: boolean;
  readonly ready: ((send: Steer) => void) | undefined;
};

export type Agent = (
  run: Run,
  worker: Worker,
  instruction: string,
  signal: AbortSignal,
  progress: (
    text: string,
    card?: HtmlCard,
    proposal?: Proposal,
    pull?: AgentPull,
    detail?: Detail,
    issue?: AgentIssue,
  ) => void,
  target: string,
  paths?: readonly string[],
  threads?: readonly Transcript[],
  control?: AgentControl,
) => Promise<string>;

export interface Execution {
  readonly folderStamp?: (
    run: Run,
  ) => { head: string; tree: string } | undefined;
  readonly accountStamp?: (run: Run) => string;
  readonly processAlive?: (pid: number) => boolean;
  readonly sketchcast?: (
    run: Run,
    root: string,
    signal: AbortSignal,
    report: (
      kind: "running" | "result" | "log" | "hook",
      stage: string,
      text: string,
      plan?: FactoryPlan,
    ) => void,
  ) => Promise<
    | string
    | {
        stage: string;
        questions: readonly import("../shared/questions.ts").QuestionItem[];
      }
  >;
  readonly available?: (run: Run) => boolean;
  readonly invoke: Agent;
  readonly summaryOptions?: (
    run: Run,
    worker: Worker,
    details: boolean,
  ) => { budget: number; details: boolean };
  readonly demo?: (
    run: Run,
    stage: Stage,
    signal: AbortSignal,
  ) => Promise<string>;
  readonly changes: (run: Run) => string;
  readonly rewindFiles?: (
    run: Run,
    project: Project,
    index: number,
    runs: readonly Run[],
    apply?: { revision: string; save: () => void },
  ) => { revision: string; count: number; paths: readonly string[] };
  readonly hookSnapshot?: (run: Run) => () => Set<string>;
  readonly snapshot?: (run: Run) => Snapshot;
}

export type Connection = Pick<Environment, "url" | "tokenKey">;

export type RunnerClient = (
  env: Connection,
  body: RunnerRequest,
  signal?: AbortSignal,
  progress?: (bytes: number) => void,
) => Promise<S.Json>;

export type GitHubApi = (
  path: string,
  body?:
    | {
        title: string;
        body: string;
        base: string;
        head: string;
        draft: boolean;
      }
    | { name: string; private: boolean }
    | { title: string; body: string }
    | {
        query: string;
        variables: {
          owner: string;
          repo: string;
          number: number;
          cursor: string | null;
        };
      }
    | { labels: readonly string[] }
    | { ref: string; inputs: Readonly<Record<string, string>> },
) => Promise<S.Json>;
