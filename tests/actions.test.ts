import {
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { Run, ungrouped } from "../shared/contracts.ts";
import {
  issue,
  ProjectRequest,
  scriptDefaults,
  type Script,
} from "../shared/projectActions.ts";
import { projectActions } from "../server/features/runs/projectActions.ts";
import { readScripts } from "../server/adapters/projects/actions.ts";
import { mergeScripts } from "../src/features/actions/state.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { openStore } from "../server/adapters/sqlite.ts";

const run = Run.make({
  id: "test",
  project: "p",
  title: "Short task",
  provider: "codex",
  model: "",
  branch: "topic",
  cwd: "",
  base: "",
  status: "completed",
  stage: "",
  diff: "",
  created: 1,
  updated: 10,
  archived: false,
  factory: chatFactory("codex"),
  entries: [],
});

const cleanup: (() => void)[] = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function fixture(base: Run = run) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-actions-")));
  let store = openStore(home, ["codex"]);
  cleanup.push(() => {
    store.close();
    rmSync(home, { force: true, recursive: true });
  });
  store.put({
    id: base.project,
    name: "Example",
    path: home,
    branch: "main",
    revision: "one",
    problem: "",
    example: false,
    factory: null,
  });
  store.save(base);

  return {
    home,
    store,
    current: () => store.get(run.id),
    restart: () => {
      store.close();
      store = openStore(home, ["codex"]);

      return store;
    },
  };
}

const script = {
  ...scriptDefaults,
  id: "build",
  name: "Build",
  command: "pnpm build",
  shortcut: "mod+alt+shift+2",
};

const requests = ProjectRequest.cases;

it("validates all saved commands, previews and key assignments", () => {
  expect(issue([script])).toBe("");
  expect(issue([{ ...script, command: "   " }])).toMatch(/command/);
  expect(issue([script, { ...script, id: "x", name: " build " }])).toMatch(
    /name/,
  );
  expect(issue([script, { ...script, id: "x", name: "Tests" }])).toMatch(
    /shortcut/,
  );

  for (const previewUrl of [
    "",
    "javascript:void(0)",
    "https://user:pass@example.org",
    "file:///tmp/test",
  ])
    expect(issue([{ ...script, previewUrl, autoOpenPreview: true }])).toMatch(
      /URL/,
    );
});

it("imports a regular project file, preserves local IDs and ignores untrusted bindings", () => {
  const { home, store, restart } = fixture();
  const file = join(home, "t3.json");
  const alias = join(home, "other");
  writeFileSync(alias, "{}");
  symlinkSync(alias, file);
  expect(() => readScripts(home)).toThrow(/regular/);
  rmSync(file);
  writeFileSync(
    file,
    JSON.stringify({
      scripts: [{ name: "Build", command: "build", async: "yes" }],
    }),
  );
  expect(() => readScripts(home)).toThrow(/scripts array/);
  writeFileSync(
    file,
    JSON.stringify({
      scripts: [
        {
          name: "Build",
          command: "build",
          shortcut: "ctrl+a",
          id: "ignored",
          runOnWorktreeCreate: true,
        },
      ],
    }),
  );
  const imported = readScripts(home);
  expect(imported[0]).toMatchObject({ shortcut: "", async: true });
  const items = mergeScripts([script], imported);
  expect(items).toEqual([
    { ...script, command: "build", runOnWorktreeCreate: true },
  ]);
  store.setScripts({ p: { revision: 1, items } });
  const restored = restart();
  expect(restored.state().scripts?.p).toEqual({ revision: 1, items });
  restored.remove("p");
  expect(restart().state().scripts?.p).toBeUndefined();
});

function actionsFixture(base: Run = run) {
  const result = fixture(base);
  const { store } = result;
  const busy = new Set<string>();
  const actions = projectActions(store, busy);
  const log: string[] = [];
  const jobs: ReturnType<typeof Promise.withResolvers<number>>[] = [];
  const stopOnSettle = vi.fn(async (_id: string) => []);

  const disconnect = actions.connect({
    readScripts,
    stopOnSettle,
    runScript: (thread, script, trigger) => {
      log.push([thread.id, script.id, trigger].join("/"));
      const job = Promise.withResolvers<number>();
      jobs.push(job);

      return { slot: "1", done: job.promise, stop: () => job.resolve(130) };
    },
  });

  cleanup.push(disconnect);

  const save = (items: readonly Script[], revision = 0) =>
    actions.handle(requests.Save.make({ project: "p", revision, items }));

  const settle = (thread: Run) =>
    store.save({ ...thread, organization: { ...ungrouped, settled: true } });

  return { ...result, actions, save, busy, log, jobs, settle, stopOnSettle };
}

it("only runs a saved action at the chosen project, revision and workspace", () => {
  const { actions, save, store, log } = actionsFixture();

  const launch = (patch: Partial<typeof input>) =>
    actions.handle(requests.Run.make({ ...input, ...patch }));

  const input = {
    project: "p",
    revision: 1,
    thread: run.id,
    workspace: "",
    script: script.id,
  };

  save([script]);
  expect(() => save([])).toThrow(/changed/);
  expect(() => launch({ revision: 0 })).toThrow(/changed/);
  expect(() => launch({ workspace: "other" })).toThrow(/workspace/);
  expect(() => launch({ script: "other" })).toThrow(/saved action/);
  store.put({
    ...store.state().projects[0],
    id: "other",
    path: store.state().projects[0].path + "/other",
  });
  store.save({ ...run, id: "second", project: "other" });
  expect(() => launch({ thread: "second" })).toThrow(/workspace/);
  expect(log).toEqual([]);
  launch({});
  expect(log).toEqual(["test/build/manual"]);
});

const first = { ...script, runOnWorktreeCreate: true, async: false };
const second = { ...first, id: "test", name: "Test", shortcut: "" };

it("cancels blocking setup and refuses to start another step after edits", async () => {
  const { actions, save, jobs, log } = actionsFixture();
  save([first, second]);
  const controller = new AbortController();
  const starting = actions.setup(run, controller.signal);
  controller.abort();
  await expect(starting).rejects.toThrow();
  expect(await jobs[0].promise).toBe(130);
  const again = actions.setup(run);
  save([], 1);
  jobs[1].resolve(0);
  await expect(again).rejects.toThrow(/changed/);
  expect(log).toEqual(["test/build/setup", "test/build/setup"]);
});

it("serializes cleanup across worktrees and skips main checkouts, reconnects and reopened threads", async () => {
  const { save, store, busy, log, jobs, settle, stopOnSettle } = actionsFixture(
    { ...run, organization: { ...ungrouped, settled: true } },
  );

  save([{ ...script, runOnSettle: true }]);
  expect(stopOnSettle).not.toHaveBeenCalled();
  const other = { ...run, id: "other", cwd: "other" };
  const last = { ...run, id: "last", cwd: "last" };
  const main = { ...run, id: "main", inPlace: true, cwd: "main" };

  for (const thread of [run, other, last, main]) {
    store.save(thread);
    settle(thread);
  }

  await vi.waitFor(() => expect(busy.has(run.id)).toBe(true));
  expect(stopOnSettle).toHaveBeenCalledTimes(4);
  expect(log).toEqual(["test/build/settle"]);
  store.save(other);
  jobs[0].resolve(1);
  await vi.waitFor(() => expect(busy.has("last")).toBe(true));
  expect(log).toEqual(["test/build/settle", "last/build/settle"]);
  jobs[1].resolve(0);
  await vi.waitFor(() => expect(busy.size).toBe(0));
  expect(log).toHaveLength(2);
});

it("keeps PR checkouts idle until approved and revokes approval on edits", async () => {
  const checkoutPull = {
    repo: "acme/app",
    number: 3,
    branch: "feature",
    target: "main",
    head: "head",
    base: "base",
    sourceRepo: "other/fork",
  };

  const pr = { ...run, checkoutPull };

  const { actions, save, log, store, settle, stopOnSettle } =
    actionsFixture(pr);

  const automatic = { ...script, runOnWorktreeCreate: true, runOnSettle: true };
  save([automatic]);
  await actions.setup(pr);
  expect(log).toEqual([]);
  const approved = { ...pr, pullActionRevision: 1 };
  store.save(approved);
  await actions.setup(approved);
  expect(log).toEqual(["test/build/setup"]);
  save([{ ...automatic, command: "edited" }], 1);
  await actions.setup(approved);
  settle(approved);
  await Promise.resolve();
  expect(stopOnSettle).toHaveBeenCalledOnce();
  expect(log).toEqual(["test/build/setup"]);
});
