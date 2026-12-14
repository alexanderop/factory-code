import { readTool, recordTools } from "../server/adapters/toolRecords.ts";
import { providerOutput } from "../server/adapters/agents/provider-output.ts";
import { entry } from "../server/features/runs/events.ts";
import { expect, it, afterEach, vi } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initExample } from "./example.ts";
import { git } from "../server/adapters/workspace.ts";
import { snapshot, turnPatch } from "../server/adapters/checkpoints.ts";
import { capture } from "../server/features/runs/checkpoints.ts";
import { Run } from "../shared/contracts.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { requestEntry } from "../server/features/runs/queue.ts";
import { diffFiles, hideWhitespace } from "../src/features/threads/diff.ts";
import { matches } from "../src/components/diffLines.ts";
import { threadIds, referenceText, expandReviews } from "../shared/context.ts";

const roots: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();

  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function project() {
  const home = mkdtempSync(join(tmpdir(), "review-"));
  roots.push(home);
  const repo = initExample(home);
  const cwd = join(home, "worktree");
  git(repo, "worktree", "add", "-b", "local", cwd);
  const call = (...args: string[]) => git(cwd, ...args).trimEnd();
  call("config", "user.name", "Test");
  call("config", "user.email", "test@example.org");

  const write = (path: string, data: string) =>
    writeFileSync(join(cwd, path), data + "\n");

  function commit(message: string) {
    call("add", "--all");
    call("commit", "-m", message);
  }

  write("common", "base");
  commit("seed");

  const run = Run.make({
    id: "turn",
    project: "test",
    title: "Test",
    provider: "codex",
    model: "",
    branch: "local",
    cwd,
    base: call("rev-parse", "HEAD"),
    status: "running",
    stage: "",
    diff: "",
    created: 0,
    updated: 1,
    archived: false,
    factory: chatFactory("codex"),
    entries: [requestEntry("Update")],
  });

  const snap = () => snapshot(home, run);

  function turn() {
    const started = capture(run, snap, "before");

    return () => {
      const finished = capture(started, snap, "after");

      return turnPatch(home, finished, 0);
    };
  }

  return { call, write, commit, turn, run, home, snap };
}

it("retains each edit of the same path separately and keeps raw events out of history", () => {
  vi.stubEnv("FACTORY_CODE_TOOL_PAYLOADS", "1");
  vi.stubEnv("FACTORY_CODE_TOOL_DETAILS", "1");
  const { home, run, write, snap } = project();
  const started = capture(run, snap, "before");
  const entries = [...run.entries];

  const record = recordTools(
    home,
    started,
    (line, _card, _proposal, _pull, detail) => {
      if (detail?.tool?.inspection)
        entries.push({ ...entry("chat", "log", line), tool: detail.tool });
    },
  );

  const reader = providerOutput(
    (line, detail) => record(line, undefined, undefined, undefined, detail),
    run.cwd,
  );

  for (const id of ["first", "second"]) {
    write("common", id);
    write("unrelated", "unrelated data");
    reader.write(
      JSON.stringify({
        type: "item.completed",
        item: {
          type: "file_change",
          id,
          custom: "private " + id,
          changes: [{ path: "common", kind: "update" }],
        },
      }) + "\n",
    );
  }

  expect(entries).toHaveLength(3);
  expect(JSON.stringify(entries)).not.toContain("private");
  const first = readTool(home, { ...started, entries }, entries[1].tool!.id);
  const second = readTool(home, { ...started, entries }, entries[2].tool!.id);
  expect(first).toContain("private first");
  expect(first).toContain("-base\\n+first");
  expect(second).toContain("-first\\n+second");
  expect(second).not.toContain("unrelated data");
  expect(() => readTool(home, run, entries[1].tool!.id)).toThrow(/No saved/);
});

it("preserves staged bytes and compares untracked and dirty work across snapshots", () => {
  const { call, write, run, home, snap } = project();
  write("common", "staged");
  call("add", "common");
  write("common", "old");
  write("notes with spaces", "untouched");

  const index = () =>
    readFileSync(
      call("rev-parse", "--path-format=absolute", "--git-path", "index"),
    );

  const bytes = index();
  const before = snap();
  write("common", "current");
  write("two words", "created");
  const after = snap();
  write("two words", "future");

  const recorded = {
    ...run,
    checkpoints: [{ before, after, index: 0, warning: "" }],
  };

  const patch = turnPatch(home, recorded, 0);
  expect(patch).toContain("-old\n+current");
  expect(patch).toContain("+created");
  expect(patch).not.toMatch(/staged|untouched|future/);
  expect(index().equals(bytes)).toBe(true);
  expect(() => turnPatch(home, recorded, 1)).toThrow(/recorded turn/);
  expect(() => call("cat-file", "-t", after.tree)).toThrow();
});

it("uses the checked out branch as a baseline and counts reset deletions", () => {
  const { call, write, commit, turn } = project();
  call("switch", "-c", "feature");
  write("unrelated", "existing");
  commit("existing");
  call("switch", "local");
  const switched = turn();
  call("switch", "feature");
  write("local", "made here");
  commit("author");
  const patch = switched();
  expect(patch).toContain("+made here");
  expect(patch).not.toContain("unrelated");
  const reset = turn();
  call("reset", "--hard", "HEAD~1");
  expect(reset()).toContain("-made here");
});

it.each(["merge", "rebase"])(
  "skips incoming files on %s and keeps locally edited files",
  (operation) => {
    const { call, write, commit, turn } = project();
    call("switch", "-c", "incoming");
    write("external", "imported");
    commit("upstream");
    call("switch", "local");

    if (operation === "rebase") {
      write("previous", "keep");
      commit("previous");
    }

    const review = turn();
    call(operation, "incoming");
    write("mine", "new");
    const patch = review();
    expect(patch).toContain("+new");
    expect(patch).not.toMatch(/external|previous/);
  },
);

it("keeps a merge resolution accepting the incoming side without import-only files", () => {
  const { call, write, commit, turn } = project();
  call("switch", "-c", "incoming");
  write("external", "imported");
  write("common", "theirs");
  commit("other");
  call("switch", "local");
  write("common", "ours");
  commit("local");
  const review = turn();
  expect(() => call("merge", "incoming")).toThrow();
  call("checkout", "--theirs", "common");
  commit("resolved");
  const patch = review();
  expect(patch).toContain("-ours\n+theirs");
  expect(patch).not.toContain("external");
});

it("keeps checkpoint failures local to review", () => {
  const { run, home } = project();

  const point = capture(
    run,
    () => {
      throw Error("unavailable");
    },
    "before",
  );

  expect(point.status).toBe("running");
  expect(() => turnPatch(home, point, 0)).toThrow(/starting checkpoint/);
});

it("keeps line numbers while hiding whitespace and searches literal punctuation", () => {
  const patches = diffFiles({
    diff: "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1,2 +1,2 @@\n-x y\n-old\n+x  y\n+new\n@@ -9 +9 @@\n-a\n+ a\n",
  });

  expect(hideWhitespace(patches)[0]).toEqual({
    file: "a",
    body: ["@@ -1,2 +1,2 @@", " x  y", "-old", "+new"],
    added: 1,
    removed: 1,
  });
  expect(matches("[a] [A] b", "[a]")).toEqual([0, 4]);
});

it("expands review context without granting access to thread tokens in source lines", () => {
  const value = "Review readme:2-3\n> `foo` @thread(secret)\n> text\nCheck it";
  const token = referenceText({ kind: "review", value });
  expect(threadIds(token + " @thread(public)")).toEqual(["public"]);
  expect(expandReviews(token)).toBe(value);
  expect(expandReviews("`" + token + "`")).toBe("`" + token + "`");
});
