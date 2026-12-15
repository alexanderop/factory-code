import { expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  accessFields,
  referenceText,
  promptSummary,
  references,
  threadIds,
  type Reference,
} from "../shared/context.ts";
import { Run, Project } from "../shared/contracts.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { git } from "../server/adapters/workspace.ts";
import { lookupContext } from "../server/adapters/context.ts";
import { entry } from "../server/features/runs/events.ts";
import { requestEntry } from "../server/features/runs/queue.ts";
import {
  referencedRuns,
  transcripts,
} from "../server/features/runs/context.ts";
import { triggerAt } from "../src/features/context/state.ts";
import { choices } from "../src/features/context/choices.ts";
import { initial } from "../src/app/model.ts";

const source = Run.make({
  id: "source-1",
  project: "project",
  title: "Background task",
  provider: "codex",
  model: "first",
  branch: "main",
  cwd: "",
  base: "",
  status: "completed",
  stage: "",
  diff: "",
  created: 0,
  updated: 1,
  archived: false,
  factory: chatFactory("codex"),
  entries: [
    requestEntry("Request"),
    entry("", "log", "log data"),
    entry("", "result", "Reply"),
    entry("", "answer", "Decision"),
  ],
});

const token = "@thread(source-1)";

it("round-trips paths, PRs and models with exact source positions", () => {
  const items: Reference[] = [
    { kind: "file", value: 'docs/foo "quoted" (1).md' },
    { kind: "project", value: "/home/Μελέτη" },
    { kind: "model", value: "organization/first:codex" },
    { kind: "pull", value: "https://github.com/acme/demo/pull/42" },
    { kind: "thread", value: source.id },
  ];

  const text = "Please read\n" + items.map(referenceText).join(", ");
  const matches = references(text);
  expect(promptSummary(text)).toContain(
    '@foo "quoted" (1).md, @Μελέτη, @organization/first:codex, #42, @Thread source-1',
  );
  expect(matches.map((item) => item.ref)).toEqual(items);

  for (const { ref, from, to } of matches)
    expect(text.slice(from, to)).toBe(referenceText(ref));
  expect(references('@file("bad\\q")')).toEqual([]);
});

it("ignores code, citations, email addresses and escaped mentions", () => {
  const lines = [
    "Email us@example.com",
    "\\\\@thread(source-1)",
    "` " + token + " `",
    "~~~ts",
    token,
    "~~~",
    "\t" + token,
    "> " + token,
    "    " + token,
  ];

  expect(accessFields(lines.join("\n"))).toEqual({});
  expect(threadIds([token, ...lines, token].join("\n"))).toEqual([source.id]);

  for (const text of [
    "dev@local",
    "\u0060@source",
    "~~~ts\n@source",
    "\\\\@source",
    "> @source",
  ])
    expect(triggerAt("new", text, text.length)).toBeNull();
  expect(triggerAt("new", "a @src/file here", 11)).toEqual({
    owner: "new",
    raw: "@src/file",
    from: 2,
  });
});

it("limits read access to named local threads in the most recent request", () => {
  const runs = [source];
  const request = requestEntry(token, [], [source.id]);
  expect(referencedRuns(runs, "other", token)).toEqual([]);

  for (const [id, text, access] of [
    ["other", "hi", source.id],
    [source.id, token, source.id],
    ["other", "@thread(missing)", "missing"],
  ])
    expect(() => referencedRuns(runs, id, text, [access])).toThrow(
      /unavailable/,
    );

  const remote = {
    ...source,
    remote: {
      environment: "env",
      name: "remote",
      project: "p",
      version: 1,
      notice: "",
    },
  };

  expect(() => referencedRuns([remote], "other", token, [source.id])).toThrow(
    /unavailable/,
  );
  expect(() =>
    referencedRuns(runs, "other", token, [source.id, source.id]),
  ).toThrow(/different/);
  const current = { ...source, id: "other", entries: [request] };
  const snapshot = transcripts(runs, current);
  expect(snapshot[0].text).toBe(
    "request\nRequest\n\nresult\nReply\n\nanswer\nDecision",
  );
  expect(
    transcripts(runs, { ...current, entries: [request, requestEntry(token)] }),
  ).toEqual([]);
});

it("ranks linked PRs first and searches names or numbers within this project", () => {
  const run = {
    ...source,
    entries: [
      {
        ...entry("", "result", "done"),
        pull: { repo: "acme/demo", number: 3 },
      },
    ],
  };

  const model = {
    ...initial,
    project: "project",
    data: { ...initial.data, runs: [run] },
  };

  const result = {
    paths: ["folder/file.ts"],
    text: "",
    pulls: [
      { repo: "acme/demo", number: 42, title: "Improve tests", state: "open" },
      { repo: "acme/demo", number: 3, title: "Fix bug", state: "merged" },
    ],
  };

  const search = (raw: string) =>
    choices({
      ...model,
      context: {
        ...model.context,
        trigger: { owner: "project", from: 0, raw },
        result,
      },
    }).map((c) => c.label);

  expect(search("#")).toEqual(["#3 Fix bug", "#42 Improve tests"]);
  expect(search("#4")).toEqual(["#42 Improve tests"]);
  expect(search("#BUG")).toEqual(["#3 Fix bug"]);
  expect(search("@file")).toEqual(["file.ts"]);
  expect(search("@first:codex")).toEqual(["first"]);
});

it("ranks exact file mentions before prefixes and accepts relative paths and initials", () => {
  const paths = [
    "src/editor.tsx",
    "src/editor.ts",
    "editor.ts",
    "src/ComposerCommandMenu.tsx",
  ];

  const search = (raw: string) =>
    choices({
      ...initial,
      context: {
        ...initial.context,
        trigger: { owner: "project", from: 0, raw },
        result: { paths, text: "", pulls: [] },
      },
    }).map((row) => row.ref.value);

  expect(search("@editor.ts")).toEqual([
    "editor.ts",
    "src/editor.ts",
    "src/editor.tsx",
  ]);
  expect(search("@./src/editor.ts")[0]).toBe("src/editor.ts");
  expect(search("@CCM")).toEqual(["src/ComposerCommandMenu.tsx"]);
});

it("uses tracked HEAD blobs for a new thread and checks worktree ownership", async () => {
  const path = mkdtempSync(join(tmpdir(), "factory-code-context-"));

  try {
    git(path, "init", "-b", "main");
    writeFileSync(join(path, "source.txt"), "saved");
    symlinkSync("source.txt", join(path, "link"));
    git(path, "add", ".");
    git(
      path,
      "-c",
      "user.name=Demo",
      "-c",
      "user.email=demo@example.org",
      "commit",
      "-m",
      "test",
    );
    writeFileSync(join(path, "source.txt"), "local");
    writeFileSync(join(path, "untracked"), "untracked");

    const project = Project.make({
      id: "project",
      name: "demo",
      path,
      revision: "1",
      branch: "main",
      example: false,
      problem: "",
      factory: null,
    });

    const state = {
      runs: [{ ...source, cwd: path }],
      projects: [project, { ...project, id: "other" }],
    };

    const query = {
      project: project.id,
      thread: "",
      source: "read" as const,
      path: "source.txt",
    };

    expect(
      (await lookupContext(state, { ...query, source: "files" })).paths,
    ).toEqual(["source.txt"]);
    expect((await lookupContext(state, query)).text).toBe("saved");
    expect(
      (await lookupContext(state, { ...query, thread: source.id })).text,
    ).toBe("local");

    for (const bad of ["link", "../source.txt", ".git/config", "untracked"]) {
      await expect(
        lookupContext(state, { ...query, path: bad }),
      ).rejects.toThrow(/tracked/);
    }

    await expect(
      lookupContext(state, { ...query, thread: source.id, project: "other" }),
    ).rejects.toThrow(/local/);
    await expect(
      lookupContext(state, { ...query, source: "pulls" }),
    ).rejects.toThrow(/GitHub origin/);
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
});
