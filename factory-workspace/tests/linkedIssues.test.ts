import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Schema } from "effect";
import { Run } from "../shared/contracts.ts";
import { AgentIssue, parseIssue } from "../shared/issues.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import {
  changeIssue,
  detectIssues,
  captureIssue,
} from "../server/features/runs/linkedIssues.ts";
import { readIssue } from "../server/adapters/issues.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { inspect } from "../server/adapters/workspace.ts";
import { initExample } from "./example.ts";

const jira = "https://store.atlassian.net/browse/PAY-482";
const linear = "https://linear.app/store/issue/PAY-482";
const github = "https://github.com/acme/shop/issues/317";

const run = Run.make({
  id: "work",
  project: "test",
  title: "Test",
  provider: "codex",
  model: "model-a",
  branch: "topic",
  cwd: "",
  base: "a".repeat(40),
  status: "completed",
  stage: "",
  diff: "",
  created: 1,
  updated: 2,
  archived: false,
  factory: chatFactory("codex"),
  entries: [],
});

it("canonicalizes issue links and ignores ambiguous keys, PRs and lookalike domains", () => {
  const text = [
    "Fix [payment](" +
      jira +
      "?token=private). See " +
      linear +
      "/retry-timeouts#comment.",
    "https://github.com/Acme/Shop/issues/317#issuecomment-1",
    "https://store.atlassian.net/jira/software/projects/PAY/boards/1?selectedIssue=PAY-482",
    "https://github.com/acme/shop/pull/42 #18 PAY-452",
    "https://github.com.evil.example/acme/shop/issues/1",
    "https://me:password@github.com/acme/shop/issues/10",
    "https://linear.app:9443/team/issue/ABC-19",
    "https://evil.example/?next=https://linear.app/team/issue/ABC-12",
  ].join("\n");

  const links = detectIssues(run, text).issueLinks;
  expect(links?.items.map((i) => i.url)).toEqual([jira, linear, github]);
  expect(
    parseIssue(
      "https://store.atlassian.net/jira/software/projects/PAY/boards/1?selectedIssue=pay-482",
    )?.url,
  ).toBe(jira);
  expect(JSON.stringify(links)).not.toContain("private");
  expect(
    Schema.is(AgentIssue)({
      url: jira,
      snapshot: { title: "Example", description: "x".repeat(64001) },
    }),
  ).toBe(false);
});

it("keeps a stable primary and respects manual unlink across detection and agent retries", () => {
  const linked = detectIssues(run, [github, jira, linear].join(" "));
  const selected = changeIssue(linked, linear, "primary");
  expect(changeIssue(selected, jira, "agent")).toBe(selected);
  expect(selected.issueLinks?.items[0].url).toBe(linear);
  const removed = changeIssue(selected, linear, "unlink");
  expect(removed.issueLinks?.items[0].url).toBe(github);
  expect(detectIssues(removed, linear + "/another-title")).toBe(removed);
  expect(changeIssue(removed, linear, "agent")).toBe(removed);
  expect(changeIssue(removed, linear, "link").issueLinks?.dismissed).toEqual(
    [],
  );
  expect(() =>
    changeIssue({ ...removed, archived: true }, linear, "link"),
  ).toThrow();
});

it("stores issue text separately across restarts and deletes it on unlink", async () => {
  const home = mkdtempSync(join(tmpdir(), "factory-issue-"));
  let store = openStore(home, ["codex"]);

  try {
    const cwd = initExample(home);
    store.put(inspect("test", cwd));
    const linked = detectIssues({ ...run, cwd }, jira);
    const ref = linked.issueLinks?.items[0];

    if (!ref) throw Error("Missing issue");

    const snapshot = {
      title: "Payment",
      description: "Private detail",
      status: "Blocked",
    };

    store.save(captureIssue(linked, ref, snapshot, "agent"), {
      url: jira,
      snapshot,
    });
    store.close();
    store = openStore(home, ["codex"]);
    const request = { id: run.id, url: jira, refresh: false };
    expect(store.get(run.id).issueLinks?.items[0].status).toBe("Blocked");
    expect(JSON.stringify(store.state())).not.toContain(snapshot.description);
    expect(await readIssue(store, request)).toEqual(snapshot);
    expect(store.issueSnapshot("another", jira)).toBeNull();
    store.save(changeIssue(store.get(run.id), jira, "unlink"));
    expect(store.issueSnapshot(run.id, jira)).toBeNull();
    await expect(readIssue(store, request)).rejects.toThrow("linked issue");
  } finally {
    store.close();
    rmSync(home, { recursive: true, force: true });
  }
});

it("rejects PR responses and a GitHub refresh that raced with unlink", async () => {
  let current = detectIssues(run, github);

  const store = {
    get: () => current,
    save: () => {
      throw Error("Unexpected save");
    },
    issueSnapshot: () => null,
  };

  const request = { id: run.id, url: github, refresh: true };

  const row = {
    title: "Preserve cart",
    html_url: github,
    state: "open",
    body: null,
    comments: 0,
    assignees: [],
  };

  await expect(
    readIssue(store, request, async () => ({ ...row, pull_request: {} })),
  ).rejects.toThrow("pull request");
  await expect(
    readIssue(store, request, async () => {
      current = changeIssue(current, github, "unlink");

      return row;
    }),
  ).rejects.toThrow("changed");
});
