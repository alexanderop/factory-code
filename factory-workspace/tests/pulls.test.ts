import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PullAction, PullReply } from "../shared/pulls.ts";
import { pullNumber } from "../src/features/pulls/state.ts";
import { checkPullPush, preparePull } from "../server/adapters/pullCheckout.ts";
import { pullRequest } from "../server/adapters/pulls.ts";
import type { Api } from "../server/adapters/pullData.ts";
import { initExample } from "./example.ts";
import {
  git,
  inspect,
  checkoutOriginal,
} from "../server/adapters/workspace.ts";

const dirs: string[] = [];

afterEach(() => {
  for (const name of dirs.splice(0))
    rmSync(name, { recursive: true, force: true });
});

const repo = "test/reader";

const target = {
  number: 1,
  head: "a".repeat(40),
  base: "b".repeat(40),
  target: "main",
};

const pull = {
  number: 1,
  title: "First",
  state: "open",
  draft: false,
  user: { login: "dev" },
  merged_at: null,
  head: { ref: "topic", sha: target.head },
  base: { ref: target.target, sha: target.base },
  updated_at: "now",
  node_id: "PR_demo",
  body: "Body",
  mergeable: true,
  requested_reviewers: [],
  changed_files: 0,
  commits: 0,
};

function fixture(api: Api) {
  const home = mkdtempSync(join(tmpdir(), "pr-test-"));
  dirs.push(home);
  const path = initExample(home);
  git(path, "remote", "add", "origin", "git@github.com:" + repo + ".git");
  const projects = [inspect("id", path)];

  return (action: PullAction, origin = repo) =>
    pullRequest({ projects }, { project: "id", repo: origin, action }, api);
}

const merge = PullAction.cases.Merge.make({ ...target, method: "squash" });

const review = PullAction.cases.Review.make({
  ...target,
  body: "",
  event: "APPROVE",
  comments: [],
});

const load = PullAction.cases.Load.make({ number: 1 });

it("resolves the registered repository and rejects foreign origins before calling GitHub", async () => {
  const paths: string[] = [];

  const call = fixture(async (path) => {
    paths.push(path);

    return [];
  });

  await expect(call(load, "other/demo")).rejects.toThrow(
    /different GitHub origin/,
  );
  await expect(
    call(
      PullAction.cases.List.make({ page: 0, filter: "all", sort: "updated" }),
    ),
  ).rejects.toThrow(/Invalid page/);
  expect(paths).toEqual([]);
  await call(
    PullAction.cases.List.make({
      page: 2,
      filter: "closed",
      sort: "popularity",
    }),
  );
  expect(paths).toEqual([
    "repos/test/reader/pulls?state=closed&sort=popularity&direction=desc&per_page=50&page=2",
  ]);
});

it("refuses a change of HEAD, base or target branch across every review write", async () => {
  let current = pull;
  const writes: string[] = [];

  const call = fixture(async (path, body) => {
    if (body) writes.push(path);

    return current;
  });

  const actions = [
    merge,
    review,
    PullAction.cases.Viewed.make({ ...target, path: "file", viewed: true }),
    PullAction.cases.Request.make({ ...target, reviewers: ["sam"] }),
  ];

  for (const next of [
    { ...pull, base: { ...pull.base, ref: "prod" } },
    { ...pull, base: { ...pull.base, sha: "d".repeat(40) } },
    { ...pull, head: { ...pull.head, sha: "e".repeat(40) } },
  ]) {
    current = next;

    for (const action of actions)
      expect(PullReply.guards.Changed(await call(action))).toBe(true);
  }

  expect(writes).toEqual([]);
});

it("never displays a patch mixed across revisions", async () => {
  let reads = 0;

  const call = fixture(async (path) => {
    if (path.endsWith("pulls/1"))
      return ++reads === 1
        ? pull
        : { ...pull, head: { ...pull.head, sha: "d".repeat(40) } };

    if (path.includes("/files?")) return [];
    throw Error("No access");
  });

  expect(PullReply.guards.Changed(await call(load))).toBe(true);
});

it("keeps unavailable checks distinct from a passing status and preserves binary files", async () => {
  const call = fixture(async (path) => {
    if (path.endsWith("pulls/1")) return { ...pull, changed_files: 1 };

    if (path.includes("/files?"))
      return [
        { filename: "asset.png", status: "added", additions: 0, deletions: 0 },
      ];

    if (path.includes("check-runs") || path === "graphql")
      throw Error("Access denied");

    if (path.includes("/status?"))
      return {
        total_count: 1,
        statuses: [
          {
            context: "Legacy",
            state: "failure",
            target_url: "javascript:void(0)",
          },
        ],
      };

    return [];
  });

  const reply = await call(load);

  if (!PullReply.guards.Detail(reply)) throw Error("Expected detail");
  expect(reply.item.warnings).toContain("Check runs unavailable.");
  expect(reply.item.checks).toEqual([
    { name: "Legacy", status: "failure", url: "" },
  ]);
  expect(reply.item.files[0]).toMatchObject({
    path: "asset.png",
    patch: "",
    viewed: "UNKNOWN",
  });
});

it("does not submit invalid review comments, merge a draft, or report a refused merge as success", async () => {
  let draft = true;
  const writes: string[] = [];

  const call = fixture(async (path, body) => {
    if (!body) return { ...pull, draft };
    writes.push(path);

    return { merged: false, message: "Required CI has not passed" };
  });

  await expect(call(merge)).rejects.toThrow(/conflicts/);
  await expect(
    call(
      PullAction.cases.Review.make({
        ...target,
        event: "COMMENT",
        body: "feedback",
        comments: [{ body: "bad", line: 0, path: "a", side: "RIGHT" }],
      }),
    ),
  ).rejects.toThrow(/comments/);
  await expect(
    call(PullAction.cases.Request.make({ ...target, reviewers: ["../user"] })),
  ).rejects.toThrow(/usernames/);
  expect(writes).toEqual([]);
  draft = false;
  await expect(call(merge)).rejects.toThrow(/CI has not passed/);
  expect(writes).toEqual(["repos/test/reader/pulls/1/merge"]);
});

it("recognizes numbers, GitHub links and checkout snippets only for the selected repository", () => {
  for (const text of [
    "7",
    " #7 ",
    "https://github.com/Test/Reader/pull/7/files?foo#diff",
    "gh pr checkout 7",
    "gh pr checkout #7 --repo test/reader",
    "gh pr checkout https://github.com/test/reader/pull/7 -R test/reader",
  ])
    expect(pullNumber(text, repo)).toBe(7);

  for (const text of [
    "gh pr checkout 7 && echo hi",
    "gh pr checkout 7 -R test/other",
    "gh pr checkout https://github.com/test/reader/pull/7 -R test/other",
    "https://github.com/other/reader/pull/7",
    "https://example.org/test/reader/pull/7",
    "https://github.com/test/reader/issues/7",
    "0",
    "#01",
  ])
    expect(pullNumber(text, repo)).toBeUndefined();
});

it("checks target and base before fetch and enforces a same-repo fast-forward on PR updates", async () => {
  const home = mkdtempSync(join(tmpdir(), "pr-branch-"));
  dirs.push(home);
  const cwd = initExample(home);
  git(cwd, "remote", "add", "origin", "https://github.com/" + repo);
  const base = git(cwd, "rev-parse", "HEAD").trim();

  const next = () => {
    git(
      cwd,
      "-c",
      "user.name=Dev",
      "-c",
      "user.email=test@example.org",
      "commit",
      "--allow-empty",
      "-m",
      "next",
    );

    return git(cwd, "rev-parse", "HEAD").trim();
  };

  const head = next();
  const sha = next();

  const p = {
    ...target,
    repo,
    sourceRepo: repo,
    branch: pull.head.ref,
    base,
    head,
  };

  const api = async () => ({
    ...pull,
    head: { ...pull.head, sha: head, repo: { full_name: repo } },
    base: { ...pull.base, sha: base },
  });

  await expect(
    preparePull(cwd, { ...p, target: "elsewhere" }, api),
  ).rejects.toThrow(/Pull request changed/);
  await expect(
    preparePull(cwd, { ...p, base: target.base }, api),
  ).rejects.toThrow(/base branch changed/);
  await expect(
    checkPullPush(cwd, { ...p, sourceRepo: "fork/reader" }, sha, api),
  ).rejects.toThrow(/same-repository/);
  await expect(
    checkPullPush(cwd, { ...p, branch: p.target }, sha, api),
  ).rejects.toThrow(/same-repository/);
  await expect(checkPullPush(cwd, p, base, api)).rejects.toThrow(/must extend/);
  await expect(checkPullPush(cwd, p, head, api)).rejects.toThrow(
    /Commit your changes/,
  );
  await expect(checkPullPush(cwd, p, sha, api)).resolves.toBeUndefined();
  const fork = "fork/reader";

  const forkAPI = async () => ({
    ...(await api()),
    head: { ...pull.head, sha: head, repo: { full_name: fork } },
  });

  await expect(
    checkPullPush(cwd, { ...p, sourceRepo: fork }, sha, forkAPI, fork),
  ).resolves.toBeUndefined();
  await expect(
    checkPullPush(
      cwd,
      { ...p, sourceRepo: fork },
      sha,
      forkAPI,
      "attacker/reader",
    ),
  ).rejects.toThrow();
  const project = inspect("p", cwd);
  const original = checkoutOriginal(project, crypto.randomUUID(), head);
  expect(original.inPlace).toBe(true);
  expect(git(cwd, "rev-parse", "HEAD").trim()).toBe(head);
  expect(git(cwd, "branch", "--show-current").trim()).toBe(original.branch);
  expect(() => checkoutOriginal(project, crypto.randomUUID(), head)).toThrow(
    /changed/,
  );
});

it("checks conversation ownership, sends reviewed merge revisions and stacks onto the PR branch", async () => {
  const mutations: string[] = [];

  const run = fixture(async (path, body) => {
    if (path.endsWith("/pulls/1"))
      return { ...pull, head: { ...pull.head, repo: { full_name: repo } } };

    if (path.endsWith("/pulls")) {
      expect(body).toMatchObject({
        base: "topic",
        head: "follow-up",
        title: "Next",
      });

      return { number: 2 };
    }

    expect(path).toBe("graphql");
    const data = JSON.parse(JSON.stringify(body));

    if (data.query.startsWith("query"))
      return {
        data: {
          node: {
            headRefOid: target.head,
            reviewThreads: {
              nodes: [
                {
                  id: "thread",
                  isResolved: false,
                  line: 7,
                  path: "lib.ts",
                  comments: { nodes: [] },
                },
              ],
              pageInfo: { hasNextPage: false },
            },
            files: {
              nodes: [],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      };
    const name = data.query.split("{")[1].split("(")[0];
    mutations.push(name);
    const input = data.variables.input;

    if (["enablePullRequestAutoMerge", "enqueuePullRequest"].includes(name))
      expect(input.expectedHeadOid).toBe(target.head);

    return { data: { [name]: { clientMutationId: input.clientMutationId } } };
  });

  const conversation = (
    thread: string,
    op: "resolve" | "unresolve" | "reply",
  ) =>
    run(
      PullAction.cases.Conversation.make({
        ...target,
        thread,
        body: "Done",
        op,
      }),
    );

  await expect(conversation("wrong", "resolve")).rejects.toThrow(/unavailable/);

  for (const op of ["resolve", "unresolve", "reply"] as const)
    await conversation("thread", op);

  for (const mode of ["auto", "disable", "enqueue", "dequeue"] as const)
    await run(
      PullAction.cases.MergePolicy.make({ ...target, mode, method: "squash" }),
    );
  expect(mutations).toEqual([
    "resolveReviewThread",
    "unresolveReviewThread",
    "addPullRequestReviewThreadReply",
    "enablePullRequestAutoMerge",
    "disablePullRequestAutoMerge",
    "enqueuePullRequest",
    "dequeuePullRequest",
  ]);
  await run(
    PullAction.cases.Stack.make({
      ...target,
      title: "Next",
      branch: "follow-up",
      body: "",
    }),
  );
});
