import { Schema as S } from "effect";

export const PullFilter = S.Literals(["open", "closed", "all"]);
export const PullSort = S.Literals(["updated", "created", "popularity"]);
export const Verdict = S.Literals(["COMMENT", "APPROVE", "REQUEST_CHANGES"]);
export const MergeMethod = S.Literals(["merge", "squash", "rebase"]);

export const LineNote = S.Struct({
  path: S.String,
  line: S.Int,
  start: S.optionalKey(S.Int),
  side: S.Literals(["LEFT", "RIGHT"]),
  body: S.String,
});

export type LineNote = typeof LineNote.Type;

const target = {
  number: S.Int,
  head: S.String,
  base: S.String,
  target: S.String,
};

export const PullAction = S.TaggedUnion({
  List: { filter: PullFilter, sort: PullSort, page: S.Int },
  Load: { number: S.Int },
  Review: {
    ...target,
    event: Verdict,
    body: S.String,
    comments: S.Array(LineNote),
  },
  Request: { ...target, reviewers: S.Array(S.String) },
  Merge: { ...target, method: MergeMethod },
  Conversation: {
    ...target,
    thread: S.String,
    op: S.Literals(["reply", "resolve", "unresolve"]),
    body: S.String,
  },
  MergePolicy: {
    ...target,
    mode: S.Literals(["auto", "disable", "enqueue", "dequeue"]),
    method: MergeMethod,
  },
  Stack: { ...target, branch: S.String, title: S.String, body: S.String },
  Viewed: { ...target, path: S.String, viewed: S.Boolean },
});

export type PullAction = typeof PullAction.Type;

export const PullRequest = S.Struct({
  project: S.String,
  repo: S.String,
  action: PullAction,
});

export type PullRequest = typeof PullRequest.Type;

export const PullRef = S.Struct({ repo: S.String, number: S.Int });

export type PullRef = typeof PullRef.Type;

export const AgentPull = S.Struct({
  ...PullRef.fields,
  watch: S.optionalKey(S.Literals(["request", "stop"])),
});

export type AgentPull = typeof AgentPull.Type;

export const LinkedPull = S.Struct({
  ...PullRef.fields,
  title: S.optionalKey(S.String),
  state: S.optionalKey(S.Literals(["open", "merged", "closed"])),
});

export type LinkedPull = typeof LinkedPull.Type;

export const PullLinks = S.Struct({
  items: S.Array(LinkedPull),
  dismissed: S.Array(S.String),
});

const summary = {
  sourceRepo: S.String,
  number: S.Int,
  title: S.String,
  author: S.String,
  branch: S.String,
  target: S.String,
  state: S.Literals(["open", "closed", "merged"]),
  draft: S.Boolean,
  updated: S.String,
};

export const PullSummary = S.Struct(summary);

export type PullSummary = typeof PullSummary.Type;

export const PullFile = S.Struct({
  path: S.String,
  status: S.String,
  previous: S.String,
  added: S.Int,
  removed: S.Int,
  patch: S.String,
  viewed: S.Literals(["VIEWED", "UNVIEWED", "DISMISSED", "UNKNOWN"]),
});

export type PullFile = typeof PullFile.Type;

export const PullCheckout = S.Struct({
  repo: S.String,
  number: S.Int,
  branch: S.String,
  target: S.String,
  head: S.String,
  base: S.String,
  sourceRepo: S.String,
});

export type PullCheckout = typeof PullCheckout.Type;

export const Conversation = S.Struct({
  id: S.String,
  isResolved: S.Boolean,
  path: S.String,
  line: S.NullOr(S.Int),
  comments: S.Struct({
    nodes: S.Array(
      S.Struct({
        body: S.String,
        author: S.NullOr(S.Struct({ login: S.String })),
      }),
    ),
  }),
});

export const PullDetails = S.Struct({
  ...summary,
  head: S.String,
  base: S.String,
  body: S.String,
  mergeable: S.NullOr(S.Boolean),
  reviewers: S.Array(S.String),
  files: S.Array(PullFile),
  comments: S.Array(
    S.Struct({
      author: S.String,
      date: S.String,
      kind: S.String,
      body: S.String,
      location: S.String,
    }),
  ),
  commits: S.Array(
    S.Struct({ sha: S.String, subject: S.String, author: S.String }),
  ),
  checks: S.Array(
    S.Struct({ name: S.String, status: S.String, url: S.String }),
  ),
  threads: S.optionalKey(S.Array(Conversation)),
  autoMerge: S.optionalKey(S.Boolean),
  queued: S.optionalKey(S.Boolean),
  warnings: S.Array(S.String),
});

export type PullDetails = typeof PullDetails.Type;

export const PullReply = S.TaggedUnion({
  List: { repo: S.String, items: S.Array(PullSummary), more: S.Boolean },
  Detail: { repo: S.String, item: PullDetails },
  Changed: { repo: S.String },
  Saved: { repo: S.String, message: S.String },
});

export type PullReply = typeof PullReply.Type;
