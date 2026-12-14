import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readSources,
  saveSources,
} from "../server/adapters/agents/transcripts.ts";
import { historyBudget } from "../server/domain/history.ts";
import { it, expect } from "vitest";
import { handoff } from "../server/domain/handoff.ts";
import { entry } from "../server/features/runs/events.ts";

it("keeps the original and recent exchanges with an unabridged current prompt and paged self retrieval", () => {
  const text = "🦦".repeat(90000);
  const prompt = "Follow up " + "a".repeat(110000) + " end request";

  const run = {
    id: "fork",
    title: "Child",
    entries: [
      entry("", "request", "Original request"),
      entry("chat", "result", text),
      entry("", "request", "Middle"),
      entry("chat", "result", text + " last answer"),
      entry("", "log", "Private activity log"),
      entry("", "request", prompt),
    ],
  };

  const { context, threads, stats } = handoff(run, [], { window: 256000 });
  expect(stats.bytes).toBeLessThanOrEqual(64000);
  expect(stats.clipped).toBe(1);
  expect(context).toContain("Original request");
  expect(context).toContain("last answer");
  expect(context.endsWith(prompt)).toBe(true);
  expect(context).toContain("read_thread with id fork");
  expect(context).not.toContain("�");
  expect(Buffer.byteLength(context)).toBeLessThan(64100 + prompt.length);
  expect(threads.map((row) => row.id)).toEqual(["fork"]);
  const dir = mkdtempSync(join(tmpdir(), "factory-code-history-"));

  try {
    saveSources(dir, threads);
    const read = readSources(dir);
    expect(read("fork", 0, 3).text).toContain("Middle");
    expect(() => read("parent", 0)).toThrow(/not referenced/);
    expect(() => read("fork", 0, 5)).toThrow(/No saved item/);

    let offset: number | null = 0,
      all = "";

    while (offset !== null) {
      const page = read("fork", offset);
      expect(page.text.length).toBeLessThanOrEqual(16000);
      expect(page.text).toBe(page.text.toWellFormed());
      all += page.text;
      offset = page.nextOffset;
    }

    expect(Buffer.byteLength(all)).toBeGreaterThan(512 * 1024);
    expect(all).toContain("Original request");
    expect(all).toContain(text + " last answer");
    expect(all).not.toContain("Private activity log");
    expect(all).not.toContain("�");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const tight = handoff(run, []);
  expect(tight.stats.budget).toBe(0);
  expect(tight.history).toEqual([]);
  expect(tight.context).toContain("read_thread");
  expect(tight.context.endsWith(prompt)).toBe(true);
});

it("uses complete short exchanges without granting thread access", () => {
  const { context, threads } = handoff(
    {
      id: "short",
      title: "Test",
      entries: [
        entry("", "request", "First prompt"),
        entry("one", "result", "First response"),
        entry("", "request", "Next task"),
        entry("two", "result", "Second response"),
        entry("two", "answer", "Approved"),
      ],
    },
    [],
  );

  expect(context).toMatch(
    /First prompt.*First response.*Next task.*Second response.*Approved/s,
  );
  expect(threads).toEqual([]);
});

it("charges for UTF-8 prompt bytes, files and a working reserve before importing messages", () => {
  const request = entry("", "request", "Run it");
  expect(historyBudget(request, "x", 16_000, 128_000)).toBe(64000);
  expect(historyBudget(request, "x", 1024)).toBe(4096);
  expect(historyBudget(request, "界".repeat(30000))).toBe(5998);
  expect(historyBudget(request, "界".repeat(32000))).toBe(0);
  const file = { id: "a", size: 1, type: "image/png", name: "img.png" };
  expect(
    historyBudget(
      {
        ...request,
        attachments: [file, { ...file, type: "text/plain", id: "b" }],
      },
      "x",
      16000,
      40000,
    ),
  ).toBe(40000 - 16000 - 8192 - 4096 - 3);
});

it("selects the final command outcome and interrupted answer, excluding commentary, files and external grants", () => {
  const tool = {
    kind: "command" as const,
    name: "Bash",
    input: "pnpm test",
    id: "x",
    output: "private prefix" + "a".repeat(2100) + "last verdict",
    exit: 1,
    files: [],
    status: "failed" as const,
    clipped: false,
    started: 0,
  };

  const run = {
    id: "mine",
    title: "Here",
    entries: [
      {
        ...entry("", "request", "Use plain CSS"),
        threadAccess: ["prior"],
        attachments: [
          { id: "old", name: "private.txt", size: 8, type: "text/plain" },
        ],
      },
      entry("", "result", "older ".repeat(20000)),
      entry("", "request", "Validate the page"),
      {
        ...entry("", "log", "internal"),
        tool: { ...tool, status: "running" as const },
      },
      { ...entry("", "log", "internal"), tool },
      {
        ...entry("", "log", "secret commentary"),
        interrupted: true,
        intermediate: true,
      },
      {
        ...entry("", "log", "Only a draft"),
        interrupted: true,
        intermediate: false,
      },
      entry("", "request", "Finish"),
    ],
  };

  const hand = handoff(run, [], { tokenCap: 1024 });
  expect(hand.stats).toMatchObject({
    outcomes: 1,
    partial: 1,
    budget: 4096,
    omitted: 1,
  });
  expect(hand.threads.map((t) => t.id)).toEqual(["mine"]);
  expect(hand.context).toMatch(
    /Use plain CSS.*Validate the page.*failed.*"exit":1.*Incomplete reply.*Only a draft.*Finish/s,
  );
  expect(JSON.stringify(hand)).not.toMatch(
    /secret commentary|last verdict|pnpm test|private.txt|internal|private prefix/,
  );
  const enabled = handoff(run, [], { details: true });
  expect(enabled.context).toContain("last verdict");
  expect(enabled.context).toContain("pnpm test");
  expect(enabled.context).not.toContain("private prefix");
  expect(enabled.recent).not.toContain("Only a draft");
});

it("sends prior roles separately but leaves stage reports and gate answers with the current task", () => {
  const run = {
    id: "thread",
    title: "Task",
    entries: [
      entry("", "request", "Initial"),
      entry("", "result", "Response"),
      entry("", "request", "Build it"),
      entry("test", "result", "Failed"),
      entry("test", "gate", "Continue?"),
      entry("test", "answer", "Yes"),
    ],
  };

  const { history, recent } = handoff(run, []);
  expect(history.map((item) => item.role)).toEqual(["user", "assistant"]);
  expect(recent).toMatch(/Build it.*Failed.*Continue\?.*Yes/s);
  expect(recent).not.toContain("Initial");
});

it("isolates compacted history from read_thread, subsequent summaries and clear boundaries", () => {
  const past = entry("", "request", "Original request");

  const marker = {
    ...entry("", "log", "Concise handoff"),
    compaction: {
      before: 4000,
      after: 170,
      items: 2,
      omitted: 0,
      clipped: 0,
      provider: "codex",
      model: "",
    },
  };

  const entries = [
    past,
    entry("", "result", "Confidential reply"),
    { ...entry("", "request", "/compact"), compactRequest: true },
    marker,
    entry("", "request", "Second request"),
    entry("", "result", "x".repeat(90000)),
    entry("", "request", "Final request"),
  ];

  const run = { id: "parent", title: "Test", entries };
  const result = handoff(run, [], { tokenCap: 1024 });
  expect(result.context).toContain("Concise handoff");
  expect(result.threads).toHaveLength(1);
  expect(JSON.stringify(result.threads)).toContain("Concise handoff");
  expect(JSON.stringify(result)).not.toMatch(
    /Original request|Confidential reply|\/compact/,
  );

  const cleared = handoff(
    {
      ...run,
      entries: [
        ...entries,
        { ...entry("", "log", "New session"), newSession: true },
        entry("", "request", "start over"),
      ],
    },
    [],
  );

  expect(cleared.history).toEqual([]);
  expect(cleared.threads).toEqual([]);
  expect(cleared.context).not.toContain("Concise handoff");
});
