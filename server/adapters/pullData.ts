import { Schema as S } from "effect";
import {
  Conversation,
  type PullDetails,
  type PullFile,
  type PullSummary,
} from "../../shared/pulls.ts";
import type { githubRequest } from "./github.ts";

export type Api = typeof githubRequest;

const user = S.NullOr(S.Struct({ login: S.String }));

const ref = S.Struct({
  ref: S.String,
  sha: S.String,
  repo: S.optionalKey(S.NullOr(S.Struct({ full_name: S.String }))),
});

const overview = {
  number: S.Int,
  title: S.String,
  state: S.Literals(["open", "closed"]),
  draft: S.optionalKey(S.Boolean),
  merged_at: S.NullOr(S.String),
  user,
  head: ref,
  base: ref,
  updated_at: S.String,
};

const brief = S.Struct(overview);
export const list = S.decodeUnknownSync(S.Array(brief));

const detail = S.Struct({
  ...overview,
  node_id: S.String,
  body: S.NullOr(S.String),
  mergeable: S.NullOr(S.Boolean),
  requested_reviewers: S.Array(user),
  changed_files: S.Int,
  commits: S.Int,
});

export const decodeDetail = S.decodeUnknownSync(detail);

export type Detail = typeof detail.Type;

export function summary(p: typeof brief.Type): PullSummary {
  return {
    number: p.number,
    sourceRepo: p.head.repo?.full_name ?? "",
    title: p.title,
    author: p.user?.login ?? "Deleted user",
    branch: p.head.ref,
    target: p.base.ref,
    state: p.merged_at ? "merged" : p.state,
    draft: p.draft ?? false,
    updated: p.updated_at,
  };
}

const comment = S.Struct({
  user,
  body: S.NullOr(S.String),
  created_at: S.optionalKey(S.String),
  submitted_at: S.optionalKey(S.NullOr(S.String)),
  state: S.optionalKey(S.String),
  path: S.optionalKey(S.String),
  line: S.optionalKey(S.NullOr(S.Int)),
  original_line: S.optionalKey(S.NullOr(S.Int)),
});

const commit = S.Struct({
  sha: S.String,
  author: user,
  commit: S.Struct({
    message: S.String,
    author: S.NullOr(S.Struct({ name: S.String })),
  }),
});

const file = S.Struct({
  filename: S.String,
  status: S.String,
  previous_filename: S.optionalKey(S.String),
  additions: S.Int,
  deletions: S.Int,
  patch: S.optionalKey(S.String),
});

const checks = S.Struct({
  total_count: S.Int,
  check_runs: S.Array(
    S.Struct({
      name: S.String,
      status: S.String,
      conclusion: S.NullOr(S.String),
      html_url: S.NullOr(S.String),
    }),
  ),
});

const statuses = S.Struct({
  total_count: S.Int,
  statuses: S.Array(
    S.Struct({
      context: S.String,
      state: S.String,
      target_url: S.NullOr(S.String),
    }),
  ),
});

const viewed = S.Struct({
  data: S.Struct({
    node: S.Struct({
      headRefOid: S.String,
      autoMergeRequest: S.optionalKey(
        S.NullOr(S.Struct({ enabledAt: S.String })),
      ),
      isInMergeQueue: S.optionalKey(S.Boolean),
      reviewThreads: S.optionalKey(
        S.Struct({
          nodes: S.Array(Conversation),
          pageInfo: S.Struct({ hasNextPage: S.Boolean }),
        }),
      ),
      files: S.Struct({
        nodes: S.Array(
          S.Struct({
            path: S.String,
            viewerViewedState: S.Literals(["VIEWED", "UNVIEWED", "DISMISSED"]),
          }),
        ),
        pageInfo: S.Struct({
          hasNextPage: S.Boolean,
          endCursor: S.NullOr(S.String),
        }),
      }),
    }),
  }),
});

const readViewed = S.decodeUnknownSync(viewed);

export const viewedQuery =
  "query($id:ID!,$after:String){node(id:$id){... on PullRequest{headRefOid autoMergeRequest{enabledAt} isInMergeQueue reviewThreads(first:100){nodes{id isResolved path line comments(last:20){nodes{body author{login}}}} pageInfo{hasNextPage}} files(first:100,after:$after){nodes{path viewerViewedState} pageInfo{hasNextPage endCursor}}}}}";

export async function viewedPaths(api: Api, p: Detail) {
  const paths = new Map<string, PullFile["viewed"]>();
  let review: Pick<PullDetails, "threads" | "autoMerge" | "queued"> = {};
  let limited = false;
  let after: string | null = null;

  for (let page = 0; page < 30; page++) {
    const {
      data: { node },
    } = readViewed(
      await api("graphql", {
        query: viewedQuery,
        variables: { id: p.node_id, after },
      }),
    );

    if (node.headRefOid !== p.head.sha) throw Error("Head changed.");

    if (!page && node.reviewThreads) {
      review = {
        threads: node.reviewThreads.nodes,
        autoMerge: !!node.autoMergeRequest,
        queued: !!node.isInMergeQueue,
      };
      limited = node.reviewThreads.pageInfo.hasNextPage;
    }

    for (const f of node.files.nodes) paths.set(f.path, f.viewerViewedState);

    if (!node.files.pageInfo.hasNextPage) break;
    after = node.files.pageInfo.endCursor;
  }

  return { paths, review, limited };
}

function safeLink(url: string | null) {
  return url && /^https:\/\/[^\s]+$/i.test(url) ? url : "";
}

export async function inspectPull(
  api: Api,
  root: string,
  p: Detail,
): Promise<PullDetails> {
  const path = root + "/pulls/" + p.number;
  const revision = root + "/commits/" + p.head.sha;
  const warnings: string[] = [];

  async function pages<T>(
    url: string,
    decode: (value: S.Json) => readonly T[],
    label: string,
    limit = 10,
  ) {
    const rows: T[] = [];

    for (let page = 1; page <= limit; page++) {
      const items = decode(await api(url + "?per_page=100&page=" + page));
      rows.push(...items);

      if (items.length < 100) return rows;
    }

    warnings.push(label + " limited to " + rows.length + " results.");

    return rows;
  }

  async function optional<T>(label: string, work: Promise<T>) {
    try {
      return await work;
    } catch {
      warnings.push(label + " unavailable.");

      return null;
    }
  }

  const comments = S.decodeUnknownSync(S.Array(comment));

  const [files, commits, discussion, inline, reviews, runs, legacy, marks] =
    await Promise.all([
      pages(path + "/files", S.decodeUnknownSync(S.Array(file)), "Files", 30),
      optional(
        "Commits",
        pages(
          path + "/commits",
          S.decodeUnknownSync(S.Array(commit)),
          "Commits",
          3,
        ),
      ),
      optional(
        "Discussion",
        pages(
          root + "/issues/" + p.number + "/comments",
          comments,
          "Discussion",
        ),
      ),
      optional(
        "Line comments",
        pages(path + "/comments", comments, "Line comments"),
      ),
      optional("Reviews", pages(path + "/reviews", comments, "Reviews")),
      optional(
        "Check runs",
        api(revision + "/check-runs?per_page=100").then(
          S.decodeUnknownSync(checks),
        ),
      ),
      optional(
        "Commit statuses",
        api(revision + "/status?per_page=100").then(
          S.decodeUnknownSync(statuses),
        ),
      ),
      optional("GitHub viewed files", viewedPaths(api, p)),
    ]);

  if (files.length < p.changed_files)
    warnings.push(
      "GitHub returned " + files.length + " of " + p.changed_files + " files.",
    );

  if (commits && commits.length < p.commits)
    warnings.push(
      "GitHub returned " + commits.length + " of " + p.commits + " commits.",
    );

  if (
    (runs && runs.total_count > runs.check_runs.length) ||
    (legacy && legacy.total_count > legacy.statuses.length)
  )
    warnings.push("Only the first 100 checks of each type are shown.");

  return {
    ...summary(p),
    head: p.head.sha,
    base: p.base.sha,
    body: p.body ?? "",
    mergeable: p.mergeable,
    reviewers: p.requested_reviewers.flatMap((r) => (r ? [r.login] : [])),
    ...marks?.review,
    warnings: marks?.limited
      ? [...warnings, "Review controls cover the first 100 conversations."]
      : warnings,
    files: files.map((f) => ({
      path: f.filename,
      status: f.status,
      previous: f.previous_filename ?? "",
      added: f.additions,
      removed: f.deletions,
      patch: f.patch ?? "",
      viewed: marks?.paths.get(f.filename) ?? "UNKNOWN",
    })),
    commits: (commits ?? []).map((c) => ({
      sha: c.sha,
      subject: c.commit.message.split("\n")[0],
      author: c.author?.login ?? c.commit.author?.name ?? "Unknown",
    })),
    checks: [
      ...(runs?.check_runs ?? []).map((c) => ({
        name: c.name,
        status: c.conclusion ?? c.status,
        url: safeLink(c.html_url),
      })),
      ...(legacy?.statuses ?? []).map((s) => ({
        name: s.context,
        status: s.state,
        url: safeLink(s.target_url),
      })),
    ],
    comments: [...(discussion ?? []), ...(reviews ?? []), ...(inline ?? [])]
      .map((c) => ({
        author: c.user?.login ?? "Deleted user",
        date: c.submitted_at ?? c.created_at ?? "",
        kind: c.state ?? "Comment",
        body: c.body ?? "",
        location: c.path
          ? c.path +
            ":" +
            (c.line ?? c.original_line ?? "") +
            (c.line ? "" : " (outdated)")
          : "",
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}
