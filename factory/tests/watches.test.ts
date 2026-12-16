import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { Effect, Exit, Scope } from "effect";
import { Action, Run, ungrouped } from "../shared/contracts.ts";
import { watching } from "../shared/watches.ts";
import { makeEngine } from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
import { initExample } from "./example.ts";
import { inspect } from "../server/adapters/workspace.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { watchService } from "../server/features/runs/watch.ts";
import { readWatch } from "../server/features/runs/watchRead.ts";
import type { GitHubApi } from "../server/ports.ts";

const cleanup: (() => void)[] = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

const pull = { repo: "acme/demo", number: 3 };
const head = "a".repeat(40);

const comment = (login: string, updatedAt: string) => ({
  id: login,
  author: { login },
  updatedAt,
});

const check = (id: string, state: string, isRequired = true) => ({
  id,
  state,
  isRequired,
  updatedAt: "today",
});

function response({
  sha = head,
  state = "OPEN",
  conflict = false,
  queued = false,
  comments = [],
  checks = [],
  more = false,
}: {
  sha?: string;
  state?: string;
  conflict?: boolean;
  queued?: boolean;
  comments?: ReturnType<typeof comment>[];
  checks?: ReturnType<typeof check>[];
  more?: boolean;
} = {}) {
  return {
    data: {
      viewer: { login: "self" },
      repository: {
        nameWithOwner: "acme/demo",
        pullRequest: {
          headRefOid: sha,
          number: 3,
          state,
          mergeable: conflict ? "CONFLICTING" : "MERGEABLE",
          isInMergeQueue: queued,
          comments: { nodes: comments },
          reviews: { nodes: [] },
          reviewThreads: { nodes: [] },
          commits: {
            nodes: [
              {
                commit: {
                  oid: sha,
                  statusCheckRollup: {
                    contexts: {
                      nodes: checks,
                      pageInfo: {
                        hasNextPage: more,
                        endCursor: more ? "next" : null,
                      },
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

function setup() {
  const home = mkdtempSync(join(tmpdir(), "factory-watch-"));
  const cwd = initExample(home);
  let store = openStore(home, ["codex"]);
  store.put(inspect("test", cwd));

  const run = Run.make({
    id: "work",
    project: "test",
    title: "Test",
    provider: "codex",
    model: "model-a",
    branch: "topic",
    cwd,
    base: head,
    status: "completed",
    stage: "",
    diff: "",
    created: 1,
    updated: 2,
    archived: false,
    factory: chatFactory("codex"),
    entries: [],
    pullLinks: { items: [pull], dismissed: [] },
  });

  store.save(run);
  let data = response();
  let api: GitHubApi = async () => data;
  const launched: Run[] = [];
  const publishing = new Set<string>();

  const build = () =>
    watchService(
      store,
      (path, body) => api(path, body),
      (next) => {
        launched.push(next);
        store.save({ ...next, status: "completed" });

        return next.id;
      },
      publishing,
    );

  let service = build();
  const current = () => store.get(run.id);
  const watch = () => current().watches?.[0];

  const change = (
    mode: "start" | "check" | "stop",
    token = watch()?.token ?? "",
  ) =>
    service.change(
      Action.cases.WatchPull.make({ id: run.id, pull, mode, token }),
    );

  const scope = Effect.runSync(Scope.make());
  cleanup.push(() => {
    Effect.runSync(Scope.close(scope, Exit.void));
    store.close();
    rmSync(home, { recursive: true, force: true });
  });

  return {
    current,
    watch,
    change,
    launched,
    publishing,
    update: (value: Parameters<typeof response>[0]) => {
      data = response(value);
    },
    api: (next: GitHubApi) => {
      api = next;
    },
    patch: (values: Partial<Run>) => store.save({ ...current(), ...values }),
    tick: () => service.tick(new AbortController().signal),
    restart: () => {
      store.close();
      store = openStore(home, ["codex"]);
      service = build();
    },
    act: (action: Action) =>
      makeEngine({ store, ...localAdapters(home, new Map()) }, scope).act(
        action,
      ),
  };
}

it("baselines failures, observes required and advisory checks and handles conflicts and merge queue drops once", async () => {
  const t = setup();
  const first = [check("build", "FAILURE"), check("lint", "PENDING", false)];
  t.update({ checks: first, queued: true });
  await t.change("start");
  await t.change("check");
  expect(t.launched).toHaveLength(0);
  t.update({
    checks: [check("build", "SUCCESS"), check("lint", "PENDING", false)],
    queued: true,
  });
  await t.change("check");
  expect(t.launched[0]?.entries.at(-1)?.text).toContain(
    "Required checks passed",
  );
  const checks = [check("build", "SUCCESS"), check("lint", "SUCCESS", false)];
  t.update({ checks, conflict: true });
  await t.change("check");
  const text = t.launched[1]?.entries.at(-1)?.text;
  expect(text).toContain("All reported checks passed");
  expect(text).toContain("Merge conflict");
  expect(text).toContain("Removed from the merge queue");
  await t.change("check");
  expect(t.launched).toHaveLength(2);
  t.update({ checks: [check("test", "FAILURE"), check("build", "PENDING")] });
  await t.change("check");
  expect(t.launched[2]?.entries.at(-1)?.text).toContain("Checks failed");
  t.update({ state: "MERGED" });
  await t.change("check");
  expect(t.launched[3]?.entries.at(-1)?.text).toContain("Pull request merged");
  expect(watching(t.current())).toEqual([]);
});

it("persists pending feedback through approval and restart without bypassing a paused queue or publication", async () => {
  const t = setup();
  t.patch({ status: "waiting" });
  await t.change("start");
  t.update({ comments: [comment("SELF", "one")] });
  await t.change("check");
  expect(t.watch()?.pending).toEqual([]);
  t.update({ comments: [comment("reviewer", "one")] });
  await t.change("check");
  expect(t.watch()?.pending).toHaveLength(1);
  expect(t.current().updated).toBe(2);
  t.restart();
  await t.tick();
  expect(t.launched).toEqual([]);
  t.patch({
    status: "completed",
    queue: {
      revision: 1,
      paused: true,
      items: [{ id: "q", provider: "codex", model: "", prompt: "Wait" }],
    },
  });
  await t.tick();
  t.patch({ queue: { revision: 2, paused: false, items: [] } });
  t.publishing.add("work");
  await t.tick();
  expect(t.launched).toHaveLength(0);
  t.publishing.clear();
  await t.tick();
  await t.tick();
  expect(t.launched).toHaveLength(1);
  expect(t.launched[0].model).toBe("model-a");
  expect(t.launched[0].entries.at(-1)?.text).toContain("comments or reviews");
  t.restart();
  await t.change("check");
  expect(t.launched).toHaveLength(1);
  t.update({ comments: [comment("reviewer", "edited")] });
  await t.change("check");
  expect(t.launched).toHaveLength(2);
});

it("stops after ten consecutive comment turns and resets the counter after a new commit", async () => {
  const t = setup();
  await t.change("start");

  for (let i = 0; i < 12; i++) {
    t.update({
      sha: i < 2 ? head : "b".repeat(40),
      comments: [comment("other", String(i))],
    });
    await t.change("check");
  }

  expect(t.launched).toHaveLength(12);
  expect(t.watch()?.stopped).toMatch(/10 comment/);
  expect(watching(t.current())).toEqual([]);
});

it("retries incomplete reads with the old snapshot, recovers and stops after eight consecutive errors", async () => {
  const t = setup();
  await t.change("start");
  t.api(async () => ({
    errors: [{ message: "hidden" }],
    ...response({ conflict: true }),
  }));
  await t.change("check");
  expect(t.watch()?.errors).toBe(1);
  expect(t.watch()?.snapshot?.conflict).toBe(false);
  t.api(async () => response({ conflict: true }));
  await t.change("check");
  expect(t.watch()?.errors).toBe(0);
  t.api(async () => {
    throw Error("unavailable");
  });

  for (let i = 0; i < 8; i++) await t.change("check");
  expect(t.watch()?.stopped).toMatch(/8 failed/);
  expect(t.launched).toHaveLength(1);
});

it("drops a late reply after stop and refuses a stale stop against a replacement watch", async () => {
  const t = setup();
  await t.change("start");
  const old = t.watch()?.token;
  let finish: (value: ReturnType<typeof response>) => void = () => {};

  t.api(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const read = t.change("check");
  await t.change("stop");
  t.api(async () => response());
  await t.change("start");
  finish(response({ conflict: true }));
  await read;
  expect(t.launched).toHaveLength(0);
  await expect(t.change("stop", old)).rejects.toThrow(/changed/);
  expect(t.watch()?.snapshot?.conflict).toBe(false);
});

it("cancels watches on unlink, settle, archive and Stop", async () => {
  const t = setup();
  const id = "work";
  await t.change("start");
  t.act(Action.cases.LinkPull.make({ id, pull, link: false }));
  expect(t.watch()).toBeUndefined();
  await expect(t.change("start")).rejects.toThrow(/linked/);
  t.act(Action.cases.LinkPull.make({ id, pull, link: true }));
  await t.change("start");
  t.act(
    Action.cases.Organize.make({
      id,
      organization: { ...ungrouped, settled: true },
    }),
  );
  expect(t.watch()).toBeUndefined();
  t.act(Action.cases.Organize.make({ id, organization: ungrouped }));
  await t.change("start");
  t.act(Action.cases.Archive.make({ id, value: true }));
  expect(t.watch()).toBeUndefined();
  t.act(Action.cases.Archive.make({ id, value: false }));
  t.patch({ status: "waiting" });
  await t.change("start");
  t.act(Action.cases.Stop.make({ id }));
  expect(t.watch()).toBeUndefined();
});

it("paginates checks and rejects a different head halfway through", async () => {
  const read = (sha: string) =>
    readWatch(pull, async (_, body) => {
      if (!body || !("variables" in body)) throw Error("missing GraphQL query");
      expect(body.query).toContain("REMOVED_FROM_MERGE_QUEUE_EVENT");

      return body.variables.cursor
        ? response({ sha, checks: [check("lint", "ERROR")] })
        : response({ more: true, checks: [check("build", "SUCCESS")] });
    });

  expect((await read(head)).failures).toHaveLength(1);
  await expect(read("c".repeat(40))).rejects.toThrow(/Incomplete/);
});

it("tracks older review comments and intermediate PR timeline events", async () => {
  const base = response();
  const details = base.data.repository.pullRequest;

  const result = await readWatch(pull, async (path) =>
    path === "graphql"
      ? {
          data: {
            ...base.data,
            repository: {
              ...base.data.repository,
              pullRequest: {
                ...details,
                comments: { nodes: [], pageInfo: { hasPreviousPage: true } },
                timelineItems: {
                  nodes: [{ __typename: "ReopenedEvent", id: "event" }],
                },
              },
            },
          },
        }
      : [{ node_id: "old", user: { login: "reviewer" }, updated_at: "edited" }],
  );

  expect(result.remarks).toContain("old/edited");
  expect(result.events).toContain("ReopenedEvent/event");
});
