import { realpathSync } from "node:fs";
import { Schema as S } from "effect";
import { PullAction, type PullRequest, PullReply } from "../../shared/pulls.ts";
import type { State } from "../../shared/contracts.ts";
import { githubRequest } from "./github.ts";
import { repository } from "./context.ts";
import { git } from "./workspace.ts";
import {
  list,
  summary,
  decodeDetail,
  inspectPull,
  viewedPaths,
} from "./pullData.ts";

const reviewed = S.decodeUnknownSync(S.Struct({ id: S.Int, state: S.String }));

const merged = S.decodeUnknownSync(
  S.Struct({ merged: S.Boolean, message: S.String }),
);

const requested = S.decodeUnknownSync(S.Struct({ number: S.Int }));

const mark = S.decodeUnknownSync(
  S.Struct({
    data: S.Record(S.String, S.Struct({ clientMutationId: S.String })),
  }),
);

export async function pullRequest(
  state: Pick<State, "projects">,
  request: PullRequest,
  api = githubRequest,
): Promise<PullReply> {
  const { project, action } = request;
  const cwd = state.projects.find((p) => p.id === project)?.path;

  if (
    !cwd ||
    realpathSync(git(cwd, "rev-parse", "--show-toplevel").trim()) !==
      realpathSync(cwd)
  )
    throw Error("Choose a local Git project.");
  const repo = repository(cwd);
  const root = "repos/" + repo;

  if (request.repo && request.repo.toLowerCase() !== repo.toLowerCase())
    throw Error(
      "This project has a different GitHub origin. Reopen Pull requests.",
    );

  if (PullAction.guards.List(action)) {
    if (action.page < 1 || action.page > 1000) throw Error("Invalid page.");

    const items = list(
      await api(
        root +
          "/pulls?state=" +
          action.filter +
          "&sort=" +
          action.sort +
          "&direction=desc&per_page=50&page=" +
          action.page,
      ),
    ).map(summary);

    return PullReply.cases.List.make({
      repo,
      items,
      more: items.length === 50,
    });
  }

  if (action.number <= 0) throw Error("Choose a pull request.");
  const path = root + "/pulls/" + action.number;

  const read = async () => {
    const p = decodeDetail(await api(path));

    if (
      p.number !== action.number ||
      !/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(p.head.sha)
    )
      throw Error("Unexpected pull request revision.");

    return p;
  };

  const p = await read();
  const changed = PullReply.cases.Changed.make({ repo });

  const saved = (message: string) =>
    PullReply.cases.Saved.make({ repo, message });

  if (PullAction.guards.Load(action)) {
    const item = await inspectPull(api, root, p);
    const latest = await read();

    if (
      latest.head.sha !== item.head ||
      latest.base.sha !== item.base ||
      latest.base.ref !== item.target ||
      latest.state !== p.state
    )
      return changed;

    return PullReply.cases.Detail.make({ repo, item });
  }

  if (request.repo !== repo)
    throw Error("Reload the repository before continuing.");

  if (
    action.head !== p.head.sha ||
    action.base !== p.base.sha ||
    action.target !== p.base.ref
  )
    return changed;

  if (p.state !== "open" || p.merged_at)
    throw Error(
      "This pull request has closed. Reload it to see its current state.",
    );

  if (PullAction.guards.Review(action)) {
    const body = action.body.trim();

    if (
      !body &&
      action.event !== "APPROVE" &&
      !(action.event === "COMMENT" && action.comments.length)
    )
      throw Error("Write a review summary.");

    if (
      action.comments.length > 100 ||
      action.comments.some(
        (c) =>
          !c.path ||
          c.line < 1 ||
          (c.start !== undefined && (c.start < 1 || c.start >= c.line)) ||
          !c.body.trim(),
      )
    )
      throw Error("Check the draft comments. Submit up to 100 at once.");

    const review = reviewed(
      await api(path + "/reviews", {
        event: action.event,
        commit_id: action.head,
        body,
        comments: action.comments.map(({ start, ...comment }) =>
          start
            ? { ...comment, start_line: start, start_side: comment.side }
            : comment,
        ),
      }),
    );

    if (review.state === "PENDING")
      throw Error(
        "GitHub kept the review pending. Check the pull request before retrying.",
      );

    return saved("Review submitted.");
  }

  if (PullAction.guards.Request(action)) {
    if (
      !action.reviewers.length ||
      action.reviewers.some((name) => !/^\w[\w-]{0,38}$/.test(name))
    )
      throw Error("Enter GitHub usernames separated by commas.");

    const result = requested(
      await api(path + "/requested_reviewers", { reviewers: action.reviewers }),
    );

    if (result.number !== p.number)
      throw Error("Check the requested reviewers on GitHub.");

    return saved("Reviewers requested.");
  }

  if (PullAction.guards.Stack(action)) {
    if (
      p.head.repo?.full_name !== repo ||
      !action.title.trim() ||
      !action.branch ||
      [p.head.ref, p.base.ref].includes(action.branch)
    )
      throw Error(
        "Choose a separate published branch in this repository and enter a title.",
      );
    git(cwd, "check-ref-format", "refs/heads/" + action.branch);

    const created = requested(
      await api(root + "/pulls", {
        base: p.head.ref,
        head: action.branch,
        title: action.title.trim(),
        body: action.body,
      }),
    );

    return saved(
      "Opened stacked PR #" + created.number + " against " + p.head.ref + ".",
    );
  }

  async function mutate(name: Mutation, input: Record<string, string>) {
    const clientMutationId = crypto.randomUUID();

    const response = mark(
      await api("graphql", {
        query: mutationQuery(name),
        variables: { input: { ...input, clientMutationId } },
      }),
    );

    if (response.data[name]?.clientMutationId !== clientMutationId)
      throw Error("GitHub did not confirm the change. Reload before retrying.");
  }

  if (PullAction.guards.Conversation(action)) {
    const { review } = await viewedPaths(api, p);
    const thread = review.threads?.find((t) => t.id === action.thread);

    if (!thread) throw Error("Conversation unavailable. Reload the review.");

    if (action.op === "reply") {
      if (!action.body.trim()) throw Error("Enter a reply.");
      await mutate("addPullRequestReviewThreadReply", {
        pullRequestReviewThreadId: thread.id,
        body: action.body.trim(),
      });

      return saved("Reply published.");
    }

    await mutate(
      action.op === "resolve" ? "resolveReviewThread" : "unresolveReviewThread",
      { threadId: thread.id },
    );

    return saved("Conversation updated.");
  }

  if (PullAction.guards.MergePolicy(action)) {
    const pullRequestId = p.node_id;
    const expectedHeadOid = p.head.sha;

    switch (action.mode) {
      case "disable":
        await mutate("disablePullRequestAutoMerge", { pullRequestId });
        break;
      case "dequeue":
        await mutate("dequeuePullRequest", { pullRequestId });
        break;
      case "auto":
        if (p.draft) throw Error("Mark the PR ready first.");
        await mutate("enablePullRequestAutoMerge", {
          pullRequestId,
          expectedHeadOid,
          mergeMethod: action.method.toUpperCase(),
        });
        break;
      case "enqueue":
        if (p.draft) throw Error("Mark the PR ready first.");
        await mutate("enqueuePullRequest", { pullRequestId, expectedHeadOid });
        break;
    }

    return saved("Merge settings updated.");
  }

  if (PullAction.guards.Viewed(action)) {
    const name = action.viewed ? "markFileAsViewed" : "unmarkFileAsViewed";

    await mutate(name, { pullRequestId: p.node_id, path: action.path });

    return saved(
      action.viewed ? "File marked viewed." : "File marked unviewed.",
    );
  }

  if (p.draft || p.mergeable === false)
    throw Error(
      "Resolve conflicts and mark the pull request ready before merging.",
    );

  const result = merged(
    await api(
      path + "/merge",
      { sha: action.head, merge_method: action.method },
      "PUT",
    ),
  );

  if (!result.merged)
    throw Error(result.message || "GitHub could not merge this pull request.");

  return saved("Pull request merged.");
}

export const mutations = [
  "addPullRequestReviewThreadReply",
  "resolveReviewThread",
  "unresolveReviewThread",
  "disablePullRequestAutoMerge",
  "dequeuePullRequest",
  "enablePullRequestAutoMerge",
  "enqueuePullRequest",
  "markFileAsViewed",
  "unmarkFileAsViewed",
] as const;

type Mutation = (typeof mutations)[number];

export function mutationQuery(name: Mutation) {
  const type = name[0].toUpperCase() + name.slice(1) + "Input";

  return (
    "mutation($input:" +
    type +
    "!){" +
    name +
    "(input:$input){clientMutationId}}"
  );
}
