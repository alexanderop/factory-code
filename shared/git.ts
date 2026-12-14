import { Schema as S } from "effect";

const Snapshot = S.Struct({ head: S.String, tree: S.String, reflog: S.String });

export type Snapshot = typeof Snapshot.Type;

export const TurnCheckpoint = S.Struct({
  owner: S.optionalKey(S.String),
  cwd: S.optionalKey(S.String),
  index: S.Int,
  before: S.NullOr(Snapshot),
  after: S.NullOr(Snapshot),
  warning: S.String,
});

export type TurnCheckpoint = typeof TurnCheckpoint.Type;

export const GitRequest = S.TaggedUnion({
  Status: {},
  Branches: {},
  SwitchBranch: {
    name: S.String,
    target: S.NullOr(S.String),
    revision: S.String,
  },
  InspectCommit: { sha: S.String },
  InspectTurn: { index: S.Int, tool: S.optionalKey(S.String) },
  Stage: { path: S.String, revision: S.String },
  Unstage: { path: S.String, revision: S.String },
  Commit: { message: S.String, revision: S.String },
});

export type GitRequest = typeof GitRequest.Type;

export const GitReview = S.Struct({
  branches: S.optionalKey(
    S.Array(S.Struct({ name: S.String, sha: S.String, occupied: S.Boolean })),
  ),
  branch: S.String,
  destination: S.String,
  source: S.String,
  upstream: S.String,
  hasRemote: S.Boolean,
  repo: S.String,
  revision: S.String,
  files: S.Array(
    S.Struct({ path: S.String, index: S.String, worktree: S.String }),
  ),
  history: S.Array(
    S.Struct({
      sha: S.String,
      subject: S.String,
      author: S.String,
      date: S.String,
    }),
  ),
  comparison: S.String,
  working: S.String,
  staged: S.String,
  turn: S.NullOr(S.Int),
  commit: S.String,
  patch: S.String,
});

export type GitReview = typeof GitReview.Type;

export const Publication = S.TaggedUnion({
  SyncPull: { expected: S.String },
  UpdatePull: { expected: S.String, fork: S.optionalKey(S.String) },
  Push: {},
  Pull: { branch: S.String },
  ConnectOrigin: { destination: S.String },
  CreateOrigin: { repo: S.String, private: S.Boolean },
  PullRequest: {
    base: S.String,
    title: S.String,
    body: S.String,
    draft: S.Boolean,
  },
});

export type Publication = typeof Publication.Type;
