import { describe, it, expect, afterEach } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  renameSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  cpSync,
} from "node:fs";
import { Effect, Exit, Scope } from "effect";
import type { Agent } from "../server/ports.ts";
import { makeEngine } from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
import { defaultHome, openStore } from "../server/adapters/sqlite.ts";
import { git, initExample, inspect } from "../server/adapters/workspace.ts";
import { readFactory } from "../server/adapters/projects/factory.ts";
import { Action, promptExample, type Run } from "../shared/contracts.ts";

const cleanup: (() => void)[] = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function temporary() {
  const folder = mkdtempSync(join(tmpdir(), "factory-code-test-"));
  cleanup.push(() => rmSync(folder, { recursive: true, force: true }));

  return folder;
}

function boot(folder: string, agent?: Agent) {
  const store = openStore(folder, ["codex"]),
    scope = Effect.runSync(Scope.make());

  const engine = makeEngine(
    { store, ...localAdapters(store.home, new Map(), agent) },
    scope,
  );

  let open = true;

  function close() {
    if (!open) return;
    open = false;
    Effect.runSync(Scope.close(scope, Exit.void));
    store.close();
  }

  cleanup.push(close);
  engine.initialize();

  return { ...engine, close };
}

function until(
  engine: ReturnType<typeof boot>,
  status: Run["status"],
  id = engine.store.state().runs[0].id,
) {
  return new Promise<Run>((ok, fail) => {
    const timer = setTimeout(() => {
      unsubscribe();
      fail(Error(JSON.stringify(engine.store.get(id).entries)));
    }, 4000);

    function check() {
      const r = engine.store.get(id);

      if (r.status === status) {
        clearTimeout(timer);
        unsubscribe();
        ok(r);
      }
    }

    const unsubscribe = engine.store.subscribe(check);
    check();
  });
}

describe("factory execution", () => {
  it("checks drafts and refuses stale writes without changing run snapshots", async () => {
    const engine = boot(temporary());
    const run = await until(engine, "waiting");
    const project = engine.store.state().projects[0];
    const file = join(project.path, run.factory.path);
    const source = run.factory.source;

    const cmd = Action.cases.FactoryEdit.make({
      id: project.id,
      revision: project.revision,
      source: source.replace("Run the verification suite?", "Verify now?"),
      save: true,
    });

    expect(() =>
      engine.act({ ...cmd, source: source.replace("to: fix", "to: missing") }),
    ).toThrow(/Unknown stage/);
    expect(readFileSync(file, "utf8")).toEqual(source);
    engine.act({ ...cmd, save: false });
    writeFileSync(file, source + "\n# local edit");
    expect(() => engine.act(cmd)).toThrow(/changed on disk/);
    expect(readFileSync(file, "utf8")).toBe(source + "\n# local edit");
    expect(engine.store.get(run.id)).toEqual(run);
  });
  it("preserves the original SQLite history and worktree paths after the rename", async () => {
    const user = temporary();
    expect(defaultHome(user)).toBe(join(user, ".factory-code"));
    const legacy = join(user, ".foundry-local");
    const first = boot(legacy);
    const run = await until(first, "waiting");
    first.close();
    const original = join(legacy, "foundry.sqlite");
    renameSync(join(legacy, "factory-code.sqlite"), original);
    const reopened = boot(defaultHome(user));
    expect(reopened.store.state().database).toBe(original);
    expect(reopened.store.get(run.id)).toEqual(run);
  });
  it("checkpoints at the gate and resumes only once after restarting SQLite", async () => {
    const folder = temporary(),
      first = boot(folder);

    const run = await until(first, "waiting");
    expect(() => openStore(folder, [])).toThrow(/already using/);
    expect(run.diff).toContain("+  if (list.some");
    expect(git(first.store.state().projects[0].path, "status", "--short")).toBe(
      "",
    );
    first.close();
    const second = boot(folder);
    expect(second.store.get(run.id)).toEqual(run);

    const answer = Action.cases.Answer.make({
      approve: true,
      id: run.id,
      version: run.updated,
      note: "LGTM",
    });

    second.act(answer);
    expect(() => second.act(answer)).toThrow(/no longer pending/);
    const finished = await until(second, "completed");
    expect(finished.entries.at(-1)?.text).toContain("All 3 tests passed");
    expect(
      finished.entries.filter((e) => e.kind === "result").map((e) => e.stage),
    ).toEqual(["reproduce", "fix", "review", "verify"]);
  });
  it("honors rejection and isolates each run", async () => {
    const e = boot(temporary());
    const r = await until(e, "waiting");
    e.act(
      Action.cases.Answer.make({
        id: r.id,
        version: r.updated,
        approve: false,
        note: "Stop",
      }),
    );
    expect(e.store.get(r.id).status).toBe("cancelled");

    const id = e.act(
      Action.cases.Start.make({
        project: "example",
        revision: e.store.state().projects[0].revision,
        prompt: promptExample,
        provider: "example",
        model: "",
        from: "",
      }),
    );

    const other = await until(e, "waiting", id);
    expect(other.cwd).not.toBe(r.cwd);
    expect(other.diff).toEqual(r.diff);
  });
  it("validates ordered choices, snapshots worker instructions and passes prior results", async () => {
    const dir = temporary(),
      repo = initExample(dir);

    const yaml = join(repo, "factory/factory.yaml");
    const calls: string[] = [];

    const e = boot(dir, async (r, w, instruction) => {
      calls.push(w.id);

      if (w.role === "foreman") {
        expect(instruction.indexOf("when bug")).toBeLessThan(
          instruction.indexOf("when feature"),
        );

        return "[2,1]";
      }

      if (w.id === "reviewer") expect(r.entries.at(-2)?.text).toBe("Fixed it");

      return w.id === "developer" ? "Fixed it" : "OK";
    });

    await until(e, "waiting");
    writeFileSync(
      yaml,
      readFileSync(yaml, "utf8").replace(
        "{ to: reproduce }",
        "{ to: [{ stage: fix, when: bug }, { stage: verify, when: feature }] }",
      ),
    );
    const p = inspect("example", repo, true);

    const id = e.act(
      Action.cases.Start.make({
        project: p.id,
        revision: p.revision,
        prompt: "Bug",
        provider: "factory",
        model: "",
        from: "",
      }),
    );

    const run = await until(e, "waiting", id);
    writeFileSync(yaml, "broken");
    e.act(
      Action.cases.Answer.make({
        approve: true,
        id,
        version: run.updated,
        note: "",
      }),
    );
    await until(e, "completed", id);
    expect(calls).toEqual(["foreman", "developer", "reviewer", "qa"]);
    expect(run.entries.find((e) => e.kind === "route")?.decision).toEqual({
      index: 0,
      to: "fix",
      when: "bug",
    });
  });
  it("records the exact rule through rework and stops safely on missing or invalid matches", async () => {
    const dir = temporary(),
      repo = initExample(dir);

    const decisions = ["[2]", "[3,1]", "[3]", "[]", "[4]", "fix"];

    const e = boot(dir, async (_, worker) =>
      worker.role === "foreman" ? decisions.shift()! : "OK",
    );

    await until(e, "waiting");
    const file = join(repo, "factory/factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "to: fix",
        "to: [{stage: reproduce, when: rework}, {stage: reproduce, when: retry}, {stage: end, when: blocked}]",
      ),
    );
    const p = inspect("example", repo, true);

    const start = () =>
      e.act(
        Action.cases.Start.make({
          project: p.id,
          revision: p.revision,
          prompt: "Route me",
          provider: "factory",
          model: "",
          from: "",
        }),
      );

    const finished = await until(e, "completed", start());
    expect(
      finished.entries.flatMap((e) => (e.decision ? [e.decision.when] : [])),
    ).toEqual(["retry", "rework", "blocked"]);

    for (const message of [
      "No route matched",
      "Invalid route selection",
      "Invalid route selection",
    ]) {
      const failed = await until(e, "failed", start());
      expect(failed.entries.at(-1)?.text).toContain(message);
      expect(failed.entries.some((e) => e.decision)).toBe(false);
    }
  });
  it("cancels the worker and never advances to the next stage", async () => {
    let stopped = false;

    const e = boot(
      temporary(),
      (_run, _worker, _prompt, signal) =>
        new Promise((_, fail) =>
          signal.addEventListener("abort", () => {
            stopped = true;
            fail(Error("aborted"));
          }),
        ),
    );

    await until(e, "waiting");

    const id = e.act(
      Action.cases.Start.make({
        project: "example",
        revision: e.store.state().projects[0].revision,
        prompt: "task",
        provider: "factory",
        model: "",
        from: "",
      }),
    );

    await expect.poll(() => e.store.get(id).stage).toBe("reproduce");
    e.act(Action.cases.Stop.make({ id }));
    await expect.poll(() => stopped).toBe(true);
    expect(e.store.get(id).status).toBe("cancelled");
  });
});

describe("OFS reader", () => {
  function fixture() {
    const dir = temporary();
    cpSync("example", dir, { recursive: true });

    const file = join(dir, "factory/factory.yaml"),
      source = readFileSync(file, "utf8");

    return { dir, file, source };
  }

  it("rejects malformed, ambiguous and unreachable graphs", () => {
    const { dir, file, source } = fixture();

    for (const yaml of [
      source + "\nname: duplicate\n",
      source.replace("to: fix", "to: nonexistent"),
      source.replace("to: end", "to: fix"),
      source.replace("stages/fix.md", "../../private"),
    ]) {
      writeFileSync(file, yaml);
      expect(() => readFactory(dir)).toThrow();
    }
  });
  it("discovers GitHub factory folders and permits disconnected stages but not start to end", () => {
    const { dir, source } = fixture();
    mkdirSync(join(dir, ".github"));
    renameSync(join(dir, "factory"), join(dir, ".github", "factory"));
    expect(readFactory(dir)?.path).toBe(".github/factory/factory.yaml");
    expect(
      readFactory(dir, source.replace("to: reproduce", "to: verify"))?.steps,
    ).toHaveLength(4);
    expect(() =>
      readFactory(dir, source.replace("to: reproduce", "to: end")),
    ).toThrow(/Cannot start at end/);
    writeFileSync(join(dir, "factory.yaml"), source);
    expect(() => readFactory(dir)).toThrow(/Multiple factory roots/);
  });
  it("never follows stage prompt symlinks", () => {
    const { dir } = fixture(),
      path = join(dir, "factory/stages/fix.md");

    rmSync(path);
    symlinkSync("/etc/hosts", path);
    expect(() => readFactory(dir)).toThrow(/symlink/);
  });
  it("scopes skill overrides and allows inspection outside Git", () => {
    const { dir } = fixture();

    for (const [suffix, body] of [
      ["skills", "shared guide"],
      ["workers/developer/skills", "override guide"],
    ]) {
      const folder = join(dir, "factory", suffix, "checks");
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        join(folder, "SKILL.md"),
        "---\nname: checks\ndescription: Check changes\n---\n" + body,
      );
    }

    const p = inspect("preview", dir);
    expect(p.problem).toMatch(/Preview only/);
    const developer = p.factory?.workers.find((w) => w.id === "developer");
    expect(developer?.body).toContain("override guide");
    expect(developer?.body).not.toContain("shared guide");
    expect(p.factory?.workers.find((w) => w.id === "reviewer")?.body).toContain(
      "shared guide",
    );
  });
  it("blocks execution when a policy is unsupported", () => {
    const { dir, file, source } = fixture();
    writeFileSync(file, source + "\nnetworkPolicy: {}\n");
    expect(readFactory(dir)?.warning).toContain("Cannot enforce");
  });
});

describe("global defaults", () => {
  it("resolves both modes, preserves project files and pins approvals and follow-ups across restarts", async () => {
    const home = temporary();
    const seen: string[] = [];

    const agent: Agent = async (run) => {
      seen.push(run.instructions ?? "");

      return "OK";
    };

    const e = boot(home, agent);
    await until(e, "waiting");
    const example = e.store.state().projects[0];
    const file = join(example.path, example.factory!.path);
    const original = readFileSync(file, "utf8");
    const repo = initExample(temporary());
    rmSync(join(repo, "factory"), { recursive: true });
    const id = e.act(Action.cases.Add.make({ path: repo }));
    e.act(
      Action.cases.CreateGlobal.make({
        revision: e.store.state().defaults.revision,
      }),
    );
    expect(() =>
      e.act(
        Action.cases.CreateGlobal.make({
          revision: e.store.state().defaults.revision,
        }),
      ),
    ).toThrow(/already exists/);

    const save = (mode: "off" | "fallback" | "all", enabled = true) =>
      e.act(
        Action.cases.SaveDefaults.make({
          revision: e.store.state().defaults.revision,
          mode,
          enabled,
          text: "Shared conventions",
        }),
      );

    writeFileSync(join(example.path, "CLAUDE.md"), "Local exception");
    save("fallback");
    expect(e.store.state().projects.map((p) => p.inherited)).toEqual([
      false,
      true,
    ]);
    expect(e.store.state().projects[1].id).toBe(id);
    save("all");
    const p = e.store.state().projects[0];
    expect(p.inherited).toBe(true);

    const start = Action.cases.Start.make({
      provider: "factory",
      project: p.id,
      model: "",
      prompt: "Create a plan",
      revision: p.revision,
      from: "",
    });

    const runId = e.act(start);
    const waiting = await until(e, "waiting", runId);
    expect(waiting.instructions).toMatch(
      /Shared conventions[\s\S]+Local exception/,
    );
    expect(waiting.inherited).toBe(true);
    e.close();
    const next = boot(home, agent);
    const d = next.store.state().defaults;
    expect(d.mode).toBe("all");
    expect(d.enabled).toBe(true);
    expect(next.store.state().projects.every((p) => p.inherited)).toBe(true);
    next.act(
      Action.cases.FactoryEdit.make({
        id: "global",
        revision: d.factoryRevision,
        source: d.factory!.source.replace("Shared workflow", "New workflow"),
        save: true,
      }),
    );
    expect(next.store.state().projects[0].factory?.name).toBe("New workflow");
    expect(readFileSync(file, "utf8")).toBe(original);
    next.act(
      Action.cases.SaveDefaults.make({
        mode: "off",
        enabled: false,
        text: "Updated",
        revision: next.store.state().defaults.revision,
      }),
    );
    expect(next.store.state().projects[0].factory?.name).toBe(
      example.factory?.name,
    );
    expect(next.store.state().projects[1].factory).toBeNull();
    next.act(
      Action.cases.Answer.make({
        id: runId,
        version: waiting.updated,
        note: "",
        approve: true,
      }),
    );
    const done = await until(next, "completed", runId);
    expect(done.factory.name).toBe("Shared workflow");
    next.act({ ...start, from: runId });
    await until(next, "waiting", runId);
    expect(seen).toEqual(Array(4).fill(waiting.instructions));
  });
  it("checks external edits and rejects symlinks before exposing or overwriting instructions", async () => {
    const home = temporary(),
      e = boot(home);

    await until(e, "waiting");
    const d = e.store.state().defaults;

    const save = Action.cases.SaveDefaults.make({
      mode: "off",
      enabled: true,
      text: "global",
      revision: d.revision,
    });

    e.act(save);
    const project = e.store.state().projects[0];
    const path = join(d.root, "CLAUDE.md");
    const revision = e.store.state().defaults.revision;
    writeFileSync(path, "external");
    expect(() => e.act({ ...save, revision })).toThrow(/Defaults changed/);
    expect(readFileSync(path, "utf8")).toBe("external");
    expect(() =>
      e.act(
        Action.cases.Start.make({
          provider: "factory",
          project: project.id,
          revision: project.revision,
          prompt: "task",
          model: "",
          from: "",
        }),
      ),
    ).toThrow(/Project changed/);
    symlinkSync(path, join(project.path, "CLAUDE.md"));
    e.act(Action.cases.Refresh.make({ id: project.id }));
    expect(e.store.state().projects[0].problem).toContain("regular file");
    rmSync(path);
    symlinkSync(join(project.path, project.factory!.path), path);
    e.act(Action.cases.ReloadDefaults.make({}));
    expect(e.store.state().defaults.textProblem).toContain("regular file");
    expect(e.store.state().defaults.text).toBe("");
  });
});

describe("Studio creation and scope", () => {
  it("only installs a starter after save, refuses stale creation and protects unrelated files", async () => {
    const home = temporary();
    const e = boot(home);
    await until(e, "waiting");
    const repo = initExample(temporary());
    rmSync(join(repo, "factory"), { recursive: true });
    const id = e.act(Action.cases.Add.make({ path: repo }));
    const source = e.store.state().starter!.source;

    const draft = Action.cases.FactoryEdit.make({
      id,
      revision: "new",
      source,
      save: false,
    });

    expect(() =>
      e.act({
        ...draft,
        source: source.replace("to: implement", "to: missing"),
      }),
    ).toThrow(/Unknown stage/);
    e.act(draft);
    expect(readFactory(repo)).toBeNull();
    mkdirSync(join(repo, "factory"));
    const note = join(repo, "factory/note.md");
    writeFileSync(note, "unchanged");
    expect(() => e.act({ ...draft, save: true })).toThrow(/already exists/);
    expect(readFileSync(note, "utf8")).toBe("unchanged");
    rmSync(join(repo, "factory"), { recursive: true });
    e.act({ ...draft, save: true });
    expect(readFactory(repo)?.workers.map((w) => w.id)).toContain("developer");
    expect(() => e.act({ ...draft, save: true })).toThrow(/changed on disk/);
    expect(e.store.state().defaults.factory).toBeNull();
  });
  it("keeps a global proposal inactive until enabled and checks revisions on save", async () => {
    const home = temporary();
    const e = boot(home);
    await until(e, "waiting");
    const local = e.store.state().projects[0].factory;
    const source = e.store.state().starter!.source;

    const draft = Action.cases.FactoryEdit.make({
      id: "global",
      revision: "new",
      source,
      save: true,
    });

    e.act(draft);
    const d = e.store.state().defaults;
    expect(d.mode).toBe("off");
    expect(e.store.state().projects[0].factory).toEqual(local);

    const update = {
      ...draft,
      revision: d.factoryRevision,
      source: source.replace("Shared workflow", "Reviewed"),
    };

    e.act({ ...update, save: false });
    const file = join(d.root, d.factory!.path);
    writeFileSync(file, source + "\n# External change\n");
    expect(() => e.act(update)).toThrow(/changed on disk/);
    expect(readFileSync(file, "utf8")).toContain("External change");
  });
});
