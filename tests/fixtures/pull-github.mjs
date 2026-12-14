#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const path = (name) => join(process.env.FACTORY_CODE_HOME, name);
const save = (name, data) => writeFileSync(path(name), JSON.stringify(data));
const [api, flag, host, url, , method] = process.argv.slice(2);

assert.deepEqual([api, flag, host], ["api", "--hostname", "github.com"]);

const body = method ? JSON.parse(readFileSync(0, "utf8")) : null;
const has = (name) => existsSync(path(name));

const sha = has("head")
  ? readFileSync(path("head"), "utf8").trim()
  : (has("moved") ? "d" : "b").repeat(40);

const user = { login: "sam" };
const date = "2026-03-19T11:00:00Z";
const merged = has("merge.json");

const pull = {
  number: 7,
  node_id: "PR_id",
  title: "Fix sorting",
  draft: false,
  user,
  head: {
    ref: "topic",
    sha,
    repo: { full_name: has("fork") ? "other/fork" : "acme/demo" },
  },
  base: { ref: "main", sha: "a".repeat(40) },
  updated_at: date,
  state: merged ? "closed" : "open",
  merged_at: merged ? date : null,
  body: "Sort the results alphabetically.",
  mergeable: true,
  changed_files: 1,
  commits: 1,
  requested_reviewers: has("reviewers.json") ? [{ login: "alex" }] : [],
};

const file = "lib/sort.ts";
const root = "repos/acme/demo";
const resource = url.split("?")[0];

function handle() {
  if (resource === "graphql") {
    const { query, variables } = body;

    if (query.includes("FactoryCodeWatch")) {
      assert.deepEqual(variables, {
        owner: "acme",
        repo: "demo",
        number: 7,
        cursor: null,
      });
      assert(query.includes("isRequired(pullRequestNumber:$number)"));
      const failed = has("ci-failed");

      return {
        data: {
          viewer: { login: "alex" },
          repository: {
            nameWithOwner: "acme/demo",
            pullRequest: {
              number: 7,
              headRefOid: sha,
              state: merged ? "MERGED" : "OPEN",
              isInMergeQueue: false,
              mergeable: "MERGEABLE",
              comments: { nodes: [] },
              reviews: { nodes: [] },
              reviewThreads: { nodes: [] },
              commits: {
                nodes: [
                  {
                    commit: {
                      oid: sha,
                      statusCheckRollup: {
                        contexts: {
                          nodes: [
                            {
                              id: "check-1",
                              status: failed ? "COMPLETED" : "IN_PROGRESS",
                              conclusion: failed ? "FAILURE" : null,
                              completedAt: failed ? date : null,
                              isRequired: true,
                            },
                          ],
                          pageInfo: { endCursor: null, hasNextPage: false },
                        },
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      };
    }

    if (query.includes("mutation")) {
      const { input } = variables;

      for (const name of [
        "addPullRequestReviewThreadReply",
        "resolveReviewThread",
        "unresolveReviewThread",
        "enablePullRequestAutoMerge",
        "disablePullRequestAutoMerge",
        "enqueuePullRequest",
        "dequeuePullRequest",
      ]) {
        if (!query.includes("{" + name + "(")) continue;
        save(name + ".json", input);

        return {
          data: { [name]: { clientMutationId: input.clientMutationId } },
        };
      }

      assert.equal(input.pullRequestId, "PR_id");
      assert.equal(input.path, file);
      const unmark = query.includes("unmarkFileAsViewed");
      save("viewed.json", !unmark);

      return {
        data: {
          [unmark ? "unmarkFileAsViewed" : "markFileAsViewed"]: {
            clientMutationId: input.clientMutationId,
          },
        },
      };
    }

    assert.equal(variables.id, "PR_id");

    const marked =
      has("viewed.json") && JSON.parse(readFileSync(path("viewed.json")));

    return {
      data: {
        node: {
          headRefOid: sha,
          reviewThreads: {
            nodes: [
              {
                id: "thread1",
                isResolved: has("resolveReviewThread.json"),
                path: file,
                line: 1,
                comments: {
                  nodes: [
                    { body: "Is this stable?", author: { login: "alex" } },
                  ],
                },
              },
            ],
            pageInfo: { hasNextPage: false },
          },
          autoMergeRequest: has("enablePullRequestAutoMerge.json")
            ? { enabledAt: date }
            : null,
          isInMergeQueue: has("enqueuePullRequest.json"),
          files: {
            nodes: [
              {
                path: file,
                viewerViewedState: has("moved")
                  ? "DISMISSED"
                  : marked
                    ? "VIEWED"
                    : "UNVIEWED",
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      },
    };
  }

  assert(resource.startsWith(root + "/"));
  const endpoint = resource.slice(root.length);

  switch (endpoint) {
    case "/pulls":
      return [
        pull,
        { ...pull, number: 8, title: "Refresh icons", draft: true },
      ];
    case "/pulls/7":
      return pull;
    case "/pulls/7/files":
      return [
        {
          filename: file,
          status: "modified",
          additions: 2,
          deletions: 1,
          patch: "@@ -1 +1,2 @@\n-return items\n+items.sort()\n+return items",
        },
      ];
    case "/pulls/7/commits":
      return [
        {
          sha,
          author: user,
          commit: { message: "Alphabetical order", author: { name: "Sam" } },
        },
      ];
    case "/issues/7/comments":
      return [{ user, body: "Ready for review", created_at: date }];
    case "/pulls/7/comments":
      return [
        {
          user,
          body: "Is this stable?",
          path: file,
          line: 1,
          created_at: date,
        },
      ];
    case "/pulls/7/reviews":
      if (!body)
        return has("review.json")
          ? [
              {
                user,
                body: "Final review",
                state: "COMMENTED",
                submitted_at: date,
              },
            ]
          : [];
      assert.equal(method, "POST");
      save("review.json", body);

      return { id: 123, state: "COMMENTED" };
    case "/pulls/7/requested_reviewers":
      save("reviewers.json", body);

      return pull;
    case "/pulls/7/merge":
      assert.equal(method, "PUT");
      save("merge.json", body);

      return { merged: true, message: "OK" };
    case "/commits/" + sha + "/check-runs":
      return {
        total_count: 1,
        check_runs: [
          {
            name: "Tests",
            status: "completed",
            conclusion: "success",
            html_url: "https://github.com/acme/demo/actions/runs/4",
          },
        ],
      };
    case "/commits/" + sha + "/status":
      return {
        total_count: 1,
        statuses: [{ context: "Preview", state: "pending", target_url: null }],
      };
    default:
      throw Error(url);
  }
}

console.log(JSON.stringify(handle()));
