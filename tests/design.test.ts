import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Task } from "../shared/tasks.ts";
import { DesignAction, emptyBook, type Research } from "../shared/design.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { inspect } from "../server/adapters/workspace.ts";
import {
  inspectEvidence,
  changedSources,
} from "../server/adapters/design/evidence.ts";
import {
  designJobs,
  designRequest,
} from "../server/adapters/design/service.ts";
import { readResearch, readConcepts } from "../server/adapters/design/agent.ts";
import { attachments } from "../server/adapters/agents/attachments.ts";

const token = {
  source: "tokens.css",
  line: 2,
  name: "--action",
  value: "wrong",
  usage: "Primary buttons",
  group: "Color",
} as const;

const system: Research = {
  summary: "A pink primary action",
  tokens: [token],
  components: [],
  patterns: [],
};

const initial = {
  title: "Picker",
  description: "One step",
  html: "<button>Choose</button>",
};

it("checks actual declarations, follows local aliases, skips escaped sources and detects drift", async () => {
  const root = mkdtempSync(join(tmpdir(), "design-evidence-"));

  try {
    const project = join(root, "project");
    mkdirSync(project);
    writeFileSync(
      join(project, "tokens.css"),
      "@import './base.css';\n:root {--action:var(--pink);--cycle:var(--cycle)}",
    );
    writeFileSync(join(project, "base.css"), ":root{--pink:#ff6bed}");
    writeFileSync(join(root, "private.css"), ":root{--action:red}");
    symlinkSync(join(root, "private.css"), join(project, "link.css"));

    const kit = await inspectEvidence(project, "codex", {
      ...system,
      tokens: [
        token,
        { ...token, name: "--cycle" },
        { ...token, source: "../private.css" },
        { ...token, source: "link.css" },
      ],
    });

    expect(kit.tokens).toHaveLength(2);
    expect(kit.tokens[0]).toMatchObject({
      value: "var(--pink)",
      resolved: "#ff6bed",
      verified: true,
    });
    expect(kit.tokens[1].resolved).toBe("var(--cycle)");
    expect(await changedSources(project, kit)).toEqual([]);
    writeFileSync(join(project, "base.css"), ":root{--pink:blue}");
    expect(await changedSources(project, kit)).toEqual(["base.css"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("rejects malformed agent output and partial comparisons", () => {
  expect(() => readResearch('{"tokens":["red"]}')).toThrow(/invalid design/);
  expect(() =>
    readConcepts(JSON.stringify({ concepts: [initial] }), true),
  ).toThrow(/complete prototype/);
});

it("persists isolated projects, revisions and guidance and exposes the selected HTML through local MCP", async () => {
  const root = mkdtempSync(join(tmpdir(), "design-project-"));
  let store = openStore(root, []);
  const a = DesignAction.cases;
  const signal = new AbortController().signal;

  const act = (
    action: DesignAction,
    raw = "",
    revision = store.designBook("one").revision,
  ) =>
    designRequest(
      store,
      { project: "one", action, revision },
      signal,
      async () => raw,
    );

  try {
    for (const id of ["one", "two"]) {
      const dir = join(root, id);
      mkdirSync(dir);
      writeFileSync(join(dir, "tokens.css"), ":root{--action:#f09}");
      store.put(inspect(id, dir, false, true));
    }

    await act(a.Research.make({ provider: "codex" }), JSON.stringify(system));
    await act(a.Guidance.make({ text: "Only one primary action." }));
    await expect(
      act(a.Guidance.make({ text: "Outdated" }), "", 1),
    ).rejects.toThrow(/another window/);
    await expect(
      act(a.Research.make({ provider: "claude-code" }), "bad"),
    ).rejects.toThrow(/invalid design/);
    expect(store.designBook("one").kit?.tokens[0].resolved).toBe("#f09");

    const pair = await act(
      a.Create.make({
        provider: "codex",
        brief: "Pick one",
        base: "",
        pair: true,
      }),
      JSON.stringify({
        concepts: [initial, { ...initial, title: "Alternative" }],
      }),
    );

    const first = pair.book.versions[0];
    await act(a.Favorite.make({ id: first.id }));
    await act(
      a.Create.make({
        provider: "codex",
        brief: "Revise",
        base: first.id,
        pair: false,
      }),
      JSON.stringify({ concepts: [{ ...initial, title: "Revision" }] }),
    );
    store.close();
    store = openStore(root, []);
    const book = store.designBook("one");
    expect(book.versions.map((v) => v.revision)).toEqual([3, 1, 2]);
    expect(book.versions[1].favorite).toBe(true);
    expect(book.guidance).toContain("one primary");
    expect(store.designBook("two")).toEqual(emptyBook);

    const grant = attachments(
      root,
      () => {},
      root,
      "project",
      undefined,
      [],
      undefined,
      undefined,
      book,
    );

    const client = new Client({ name: "design-test", version: "1" });

    try {
      const config = JSON.parse(grant.claude[1]).mcpServers.factory_code;
      await client.connect(new StdioClientTransport(config));

      const source = await client.callTool({
        name: "design_context",
        arguments: { prototype: first.id },
      });

      expect(JSON.stringify(source.content)).toContain("Choose</button>");

      const overview = await client.callTool({
        name: "design_context",
        arguments: {},
      });

      expect(JSON.stringify(overview.content)).toContain("one primary");
      expect(JSON.stringify(overview.content)).not.toContain("<button>");
    } finally {
      await client.close();
      grant.close();
    }

    await act(a.Delete.make({ id: first.id }));
    expect(store.designBook("one").versions).toHaveLength(2);
    store.remove("one");
    expect(store.designBook("one")).toEqual(emptyBook);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

it("reconnects to one in-flight job and stops it without losing the previous system", async () => {
  const root = mkdtempSync(join(tmpdir(), "design-jobs-"));
  const store = openStore(root, []);
  const a = DesignAction.cases;

  try {
    const project = "jobs";
    const dir = join(root, project);
    mkdirSync(dir);
    store.put(inspect(project, dir, false, true));
    const prior = { ...emptyBook, guidance: "Prior guidance" };
    store.saveDesign(project, prior);

    const jobs = designJobs(
      store,
      async (_cwd, _provider, signal) =>
        new Promise<string>((_, reject) =>
          signal.addEventListener("abort", () => reject(Error("Stopped"))),
        ),
    );

    const run = (action: DesignAction) =>
      jobs.run({ project, revision: 0, action });

    const running = run(a.Research.make({ provider: "codex" }));
    const id = store.state().tasks?.[0]?.id ?? "";
    expect(id).toBeTruthy();
    expect((await run(a.Load.make({}))).pending).toBe(id);
    await expect(run(a.Stop.make({ id: "old" }))).rejects.toThrow(/changed/);
    store.dismissTask(id);
    expect(store.state().tasks?.[0]?.status).toBe("running");
    const watching = run(a.Wait.make({ id }));
    await expect(run(a.Research.make({ provider: "codex" }))).rejects.toThrow(
      /running/,
    );
    const outcome = Promise.allSettled([running, watching]);
    expect((await run(a.Stop.make({ id }))).book).toEqual(prior);
    expect((await outcome).map((x) => x.status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(store.state().tasks?.[0]?.status).toBe("stopped");
    store.dismissTask(id);
    expect(store.state().tasks).toEqual([]);
    jobs.close();
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

it("recovers interrupted briefs on restart without re-running or crossing projects", () => {
  const root = mkdtempSync(join(tmpdir(), "factory-interrupt-"));
  let store = openStore(root, []);

  try {
    for (const project of ["a", "b"]) {
      const dir = join(root, project);
      mkdirSync(dir);
      store.put(inspect(project, dir, false, true));
      store.saveTask(
        Task.cases.Design.make({
          project,
          id: project,
          started: 1,
          status: "running",
          versions: [],
          error: "",
          action: DesignAction.cases.Create.make({
            brief: "Request for " + project,
            provider: "claude-code",
            base: "v1",
            pair: false,
          }),
        }),
      );
    }

    store.close();
    store = openStore(root, []);
    expect(store.state().tasks).toMatchObject([
      {
        project: "b",
        status: "interrupted",
        action: {
          brief: "Request for b",
          provider: "claude-code",
          base: "v1",
          pair: false,
        },
      },
      {
        project: "a",
        status: "interrupted",
        action: { brief: "Request for a" },
      },
    ]);
    store.remove("a");
    expect(store.state().tasks?.map((t) => t.project)).toEqual(["b"]);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

it("reviews uncited components and changed CSS, preserving the approved system until applied", async () => {
  const root = mkdtempSync(join(tmpdir(), "design-review-"));
  const dir = join(root, "one");
  const css = join(dir, "tokens.css");
  const store = openStore(root, []);
  const a = DesignAction.cases;
  const signal = new AbortController().signal;
  let prompt = "";

  const act = (action: DesignAction, raw = "") =>
    designRequest(
      store,
      { project: "one", action, revision: store.designBook("one").revision },
      signal,
      async (_cwd, _provider, _signal, task) => {
        prompt = task ?? "";

        return raw;
      },
    );

  const patch = {
    report: "Examined the project.",
    tokens: [],
    components: [],
    patterns: [],
    remove: { tokens: [], components: [], patterns: [] },
  };

  type ReviewFixture = {
    components?: Research["components"];
    report?: string;
    remove?: { tokens: number[]; components: number[]; patterns: number[] };
    tokens?: string;
  };

  const check = (changes: ReviewFixture = {}) =>
    act(
      a.Review.make({ provider: "claude-code" }),
      JSON.stringify({ ...patch, ...changes }),
    );

  const button = {
    name: "Button",
    source: "Button.ts",
    line: 1,
    usage: "Main action",
    states: ["hover"],
  };

  try {
    mkdirSync(dir);
    writeFileSync(css, ":root{--action:#f09}");
    store.put(inspect("one", dir, false, true));
    await act(a.Research.make({ provider: "codex" }), JSON.stringify(system));
    await act(a.Guidance.make({ text: "Use project buttons." }));
    const saved = (await act(a.Save.make({ ...initial, base: "" }))).book;
    const clean = await check();
    expect(prompt).toContain('"changedFiles":[]');
    expect(prompt).toContain("--action");
    expect(clean.book.review).toMatchObject({
      proposal: null,
      provider: "claude-code",
    });
    expect(clean.book.kit).toEqual(saved.kit);
    writeFileSync(join(dir, "Button.ts"), "export const Button = 'button'");

    const staged = await check({
      components: [button],
      report: "Reviewed. ".repeat(70),
    });

    expect(prompt).toContain('"changedFiles":[]');
    expect(staged.book.review?.proposal?.components).toEqual([button]);
    expect(store.designBook("one").kit).toEqual(saved.kit);
    await act(a.Dismiss.make({}));
    expect(store.designBook("one").review).toBeUndefined();
    await expect(
      check({ remove: { ...patch.remove, tokens: [1] } }),
    ).rejects.toThrow(/unknown design entry/);
    await expect(
      check({ components: [{ ...button, source: "missing.ts" }] }),
    ).rejects.toThrow(/could not be verified/);
    await expect(check({ tokens: "bad" })).rejects.toThrow(
      /invalid design review/,
    );
    writeFileSync(css, ":root{--action:#123456}");
    const result = await check({ components: [button] });
    expect(prompt).toContain('"changedFiles":["tokens.css"]');
    expect(result.book.kit).toEqual(saved.kit);
    expect(result.book.review?.proposal?.tokens[0].resolved).toBe("#123456");
    writeFileSync(css, ":root{--action:#654321}");
    await expect(act(a.Apply.make({}))).rejects.toThrow(/Sources changed/);
    expect(store.designBook("one").kit).toEqual(saved.kit);
    await check({ components: [button] });
    const applied = (await act(a.Apply.make({}))).book;
    expect(applied.review).toBeUndefined();
    expect(applied.kit?.tokens[0].resolved).toBe("#654321");
    expect(applied.kit?.components).toEqual([button]);
    expect(applied.versions).toEqual(saved.versions);
    expect(applied.guidance).toEqual(saved.guidance);

    const removed = await check({
      remove: { ...patch.remove, components: [0] },
    });

    expect(removed.book.review?.proposal?.components).toEqual([]);
    expect(removed.book.kit).toEqual(applied.kit);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
