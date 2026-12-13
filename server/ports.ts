import type { Schema as S } from "effect";
import type {
  Action,
  Defaults,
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
  readonly state: () => State;
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: (id: string) => Run;
  readonly save: (run: Run) => void;
  readonly put: (project: Project) => void;
  readonly remove: (id: string) => void;
  readonly currentDefaults: () => Defaults;
  readonly reloadDefaults: (prefs?: Preferences) => void;
  readonly setEnvironments: (environments: readonly Environment[]) => void;
}

export type Inspect = (id: string, path: string, example?: boolean) => Project;

export interface ProjectFiles {
  readonly inspect: Inspect;
  readonly resolvePath: (input: string) => string;
  readonly example: () => string;
  readonly checkout: (
    project: Project,
    id: string,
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

export type Agent = (
  run: Run,
  worker: Worker,
  instruction: string,
  signal: AbortSignal,
  progress: (text: string, card?: HtmlCard, proposal?: Proposal) => void,
  target: string,
) => Promise<string>;

export interface Execution {
  readonly invoke: Agent;
  readonly demo: (
    run: Run,
    stage: Stage,
    signal: AbortSignal,
  ) => Promise<string>;
  readonly changes: (run: Run) => string;
}

export type Connection = Pick<Environment, "url" | "tokenKey">;

export type RunnerClient = (
  env: Connection,
  body: RunnerRequest,
  signal?: AbortSignal,
) => Promise<S.Json>;

export type GitHubApi = (
  path: string,
  body?:
    | { title: string; body: string }
    | { labels: readonly string[] }
    | { ref: string; inputs: Readonly<Record<string, string>> },
) => Promise<S.Json>;
