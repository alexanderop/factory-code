import { Schema as S } from "effect";
import type { PullRef } from "../../../shared/pulls.ts";
import type { WatchSnapshot } from "../../../shared/watches.ts";
import type { GitHubApi } from "../../ports.ts";

const query = `query FactoryCodeWatch($owner:String!, $repo:String!, $number:Int!, $cursor:String) {
  viewer { login }
  repository(owner:$owner, name:$repo) {
    nameWithOwner
    pullRequest(number:$number) {
      number state headRefOid mergeable isInMergeQueue
      commits(last:1) { nodes { commit {
        oid
        statusCheckRollup {
          contexts(first:100,after:$cursor) {
            pageInfo { hasNextPage endCursor }
            nodes {
              ... on CheckRun {
                id status conclusion completedAt isRequired(pullRequestNumber:$number)
              }
              ... on StatusContext {
                id state updatedAt isRequired(pullRequestNumber:$number)
              }
            }
          }
        }
      } } }
      comments(last:100) { nodes { id updatedAt author { login } } }
      reviews(last:100) { nodes { id updatedAt state author { login } } }
      reviewThreads(last:50) { nodes { comments(last:10) { nodes { id updatedAt author { login } } } } }
    }
  }
}`;

const actor = S.NullOr(S.Struct({ login: S.String }));
const remark = S.Struct({ id: S.String, updatedAt: S.String, author: actor });
const nodes = <A extends S.Top>(node: A) => S.Struct({ nodes: S.Array(node) });

const check = S.Union([
  S.Struct({
    id: S.String,
    status: S.String,
    conclusion: S.NullOr(S.String),
    completedAt: S.NullOr(S.String),
    isRequired: S.Boolean,
  }),
  S.Struct({
    id: S.String,
    state: S.String,
    updatedAt: S.String,
    isRequired: S.Boolean,
  }),
]);

const rollup = S.Struct({
  contexts: S.Struct({
    nodes: S.Array(check),
    pageInfo: S.Struct({
      hasNextPage: S.Boolean,
      endCursor: S.NullOr(S.String),
    }),
  }),
});

const commit = S.Struct({ oid: S.String, statusCheckRollup: S.NullOr(rollup) });

const pull = S.Struct({
  number: S.Int,
  state: S.Literals(["OPEN", "MERGED", "CLOSED"]),
  headRefOid: S.String,
  mergeable: S.Literals(["CONFLICTING", "MERGEABLE", "UNKNOWN"]),
  isInMergeQueue: S.Boolean,
  commits: nodes(S.Struct({ commit })),
  comments: nodes(remark),
  reviews: nodes(S.Struct({ ...remark.fields, state: S.String })),
  reviewThreads: nodes(S.Struct({ comments: nodes(remark) })),
});

const decode = S.decodeUnknownSync(
  S.Struct({
    errors: S.optionalKey(S.Array(S.Unknown)),
    data: S.Struct({
      viewer: S.Struct({ login: S.String }),
      repository: S.Struct({ nameWithOwner: S.String, pullRequest: pull }),
    }),
  }),
);

function outcome(c: typeof check.Type) {
  const result =
    "state" in c
      ? c.state
      : c.status === "COMPLETED"
        ? c.conclusion
        : "PENDING";

  const key = c.id + "/" + ("updatedAt" in c ? c.updatedAt : c.completedAt);
  const passed = !!result && ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result);

  const pending =
    !result ||
    ["EXPECTED", "PENDING", "WAITING", "IN_PROGRESS", "QUEUED"].includes(
      result,
    );

  return { key, required: c.isRequired, passed, pending };
}

function snapshot(
  p: typeof pull.Type,
  viewer: string,
  checks: readonly (typeof check.Type)[],
): WatchSnapshot {
  const outcomes = checks.map(outcome);
  const required = outcomes.filter((c) => c.required);

  const remarks = [
    ...p.comments.nodes,
    ...p.reviews.nodes.filter((r) => r.state !== "PENDING"),
    ...p.reviewThreads.nodes.flatMap((t) => t.comments.nodes),
  ].filter(
    (r) => r.author && r.author.login.toLowerCase() !== viewer.toLowerCase(),
  );

  return {
    head: p.headRefOid,
    state: ({ MERGED: "merged", CLOSED: "closed", OPEN: "open" } as const)[
      p.state
    ],
    conflict: p.mergeable === "UNKNOWN" ? null : p.mergeable === "CONFLICTING",
    queued: p.isInMergeQueue,
    pending: outcomes.filter((c) => c.pending).length,
    requiredPassed: required.length > 0 && required.every((c) => c.passed),
    allPassed: outcomes.length > 0 && outcomes.every((c) => c.passed),
    failures: outcomes.flatMap((c) => (!c.passed && !c.pending ? [c.key] : [])),
    finished: outcomes.flatMap((c) => (!c.pending ? [c.key] : [])),
    remarks: remarks.map((r) => r.id + "/" + r.updatedAt),
  };
}

export async function readWatch(ref: PullRef, api: GitHubApi) {
  const [owner, repo] = ref.repo.split("/");
  let cursor: string | null = null;
  let head = "";
  const checks: (typeof check.Type)[] = [];

  for (let page = 0; page < 50; page++) {
    const response = decode(
      await api("graphql", {
        query,
        variables: { owner, repo, number: ref.number, cursor },
      }),
    );

    const { repository, viewer } = response.data;
    const p = repository.pullRequest;
    const c = p.commits.nodes[0]?.commit;

    if (
      response.errors?.length ||
      repository.nameWithOwner.toLowerCase() !== ref.repo.toLowerCase() ||
      p.number !== ref.number ||
      !c ||
      c.oid !== p.headRefOid ||
      !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(c.oid) ||
      (head && head !== c.oid)
    )
      throw Error("Incomplete PR snapshot.");
    head = c.oid;
    const contexts = c.statusCheckRollup?.contexts;
    checks.push(...(contexts?.nodes ?? []));

    if (!contexts?.pageInfo.hasNextPage)
      return snapshot(p, viewer.login, checks);
    cursor = contexts.pageInfo.endCursor;

    if (!cursor) break;
  }

  throw Error("Incomplete check results.");
}
