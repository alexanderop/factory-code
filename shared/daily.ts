import { Schema as S } from "effect";
import { AcpProvider } from "./models.ts";

const text = S.String.check(S.isMaxLength(1024));

export const WorkspaceSettings = S.Struct({
  branch: text,
  sparse: text,
  submodules: S.Literals(["off", "top", "recursive"]),
  layout: S.Literals(["flat", "project", "date"]),
  setupMoves: S.Boolean,
  previewWait: S.Int,
});

export type WorkspaceSettings = typeof WorkspaceSettings.Type;

export const workspaceDefaults: WorkspaceSettings = {
  branch: "",
  sparse: "",
  submodules: "off",
  layout: "flat",
  setupMoves: false,
  previewWait: 15,
};

const task = {
  thread: S.optionalKey(text),
  project: text,
  name: text,
  prompt: S.String.check(S.isMaxLength(120000)),
  provider: S.Literals([
    "codex",
    "claude-code",
    "factory",
    ...AcpProvider.literals,
  ]),
  model: text,
  next: S.Int,
  minutes: S.Int,
};

export const Automation = S.Struct({
  ...task,
  id: text,
  enabled: S.Boolean,
  revision: text,
  activeRun: S.optionalKey(text),
  history: S.Array(S.Struct({ at: S.Int, run: text, error: text })),
});

export type Automation = typeof Automation.Type;

const preferences = {
  scratchDays: S.Int,
  compactMinutes: S.Int,
  idleMinutes: S.Int,
  context: S.Boolean,
  nativeCompact: S.Boolean,
};

export const BrowserPolicy = S.Struct({
  internal: S.Boolean,
  agent: S.Boolean,
  search: S.Literals(["Address only", "DuckDuckGo", "Google"]),
  recordFps: S.Literals([3, 5, 10]),
  overlay: S.Boolean,
});

export const defaultBrowserPolicy: typeof BrowserPolicy.Type = {
  internal: false,
  agent: true,
  search: "Address only",
  recordFps: 10,
  overlay: false,
};

export function browserPolicy(
  daily: Daily | undefined,
  run?: { project: string; remote?: { environment: string } },
) {
  return (
    daily?.browser?.[
      JSON.stringify([run?.project, run?.remote?.environment ?? "local"])
    ] ?? defaultBrowserPolicy
  );
}

export const Access = S.Literals(["Full", "Read only", "Blocked"]);

const Collection = S.Struct({
  name: text,
  projects: S.Array(text).check(S.isMaxLength(100)),
});

export const Daily = S.Struct({
  inboxReceipt: S.optionalKey(S.String),
  collections: S.optionalKey(S.Array(Collection)),
  browser: S.optionalKey(S.Record(S.String, BrowserPolicy)),
  access: S.optionalKey(S.Record(S.String, Access)),
  revision: S.Int,
  ...preferences,
  projects: S.Record(S.String, WorkspaceSettings),
  jobs: S.Array(Automation),
});

export type Daily = typeof Daily.Type;

export const defaults: Daily = {
  revision: 0,
  projects: {},
  jobs: [],
  scratchDays: 0,
  compactMinutes: 0,
  idleMinutes: 10,
  context: false,
  nativeCompact: false,
};

export const DailyChange = S.TaggedUnion({
  Collection: Collection.fields,
  Browser: { id: text, policy: BrowserPolicy },
  Access: { environment: text, mode: Access },
  Preferences: preferences,
  Workspace: { project: text, options: WorkspaceSettings },
  Schedule: { ...task, id: text },
  Job: { id: text, op: S.Literals(["pause", "resume", "remove", "run"]) },
  Clean: { id: text, version: S.Int },
});

export type DailyChange = typeof DailyChange.Type;

export function sparseFolders(value: string) {
  const result = value
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

  if (
    result.some(
      (path) =>
        path.startsWith("-") ||
        /[\\*?[\]\p{Cc}]/u.test(path) ||
        path
          .split("/")
          .some(
            (part) => !part || [".", "..", ".git"].includes(part.toLowerCase()),
          ),
    )
  )
    throw Error("Enter relative folder names separated by commas.");

  return result;
}
