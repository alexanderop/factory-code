import { it, expect, afterEach } from "vitest";
import { Effect, Exit, Scope } from "effect";
import { mkdtempSync, rmSync, appendFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeEngine } from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample, inspect } from "../server/adapters/workspace.ts";
import { RunnerRequest } from "../shared/runner.ts";
import { Action, localFactoryReady, permitted } from "../shared/contracts.ts";
import { runnerClient } from "../server/adapters/runner-client.ts";

const cleanup: (() => void)[] = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "factory-code-profiles-"));
  const repo = initExample(dir);
  const store = openStore(dir, ["codex"]);
  const scope = Effect.runSync(Scope.make());

  const engine = makeEngine(
    {
      store,
      ...localAdapters(store.home, new Map(), async () => "Direct success"),
    },
    scope,
  );

  cleanup.push(() => {
    Effect.runSync(Scope.close(scope, Exit.void));
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const file = join(repo, "factory/factory.yaml");

  const inspectProject = () => {
    store.put(inspect("example", repo));
    const project = store.state().projects[0];

    const start = (direct: boolean) =>
      engine.act(
        Action.cases.Start.make({
          project: project.id,
          revision: project.revision,
          direct,
          provider: "codex",
          model: "",
          prompt: "Work locally",
          from: "",
        }),
      );

    return { project, start };
  };

  return { file, inspectProject, store };
}

it("keeps local direct conversations available when a project restricts execution", () => {
  const { file, inspectProject, store } = setup();
  appendFileSync(
    file,
    "\nx-factory-code:\n  environments:\n    allow: [github, Team]\n    recommend: Team\n",
  );
  const { project, start } = inspectProject();
  expect(localFactoryReady(project)).toBe(false);
  expect(permitted(project.factory, "Team")).toBe(true);
  expect(permitted(project.factory, "Other")).toBe(false);
  expect(() => start(false)).toThrow(/allowed/);
  expect(store.get(start(true)).factory.path).toBe("");
});

it("never starts a restricted factory and never treats broken instructions as a factory error", () => {
  const { file, inspectProject, store } = setup();
  appendFileSync(file, "\nnetworkPolicy: {}\n");
  const guarded = inspectProject();
  expect(() => guarded.start(false)).toThrow(/Cannot enforce/);
  expect(store.get(guarded.start(true)).factory.name).toBe("Direct thread");
  writeFileSync(file, "broken: [");
  expect(store.get(inspectProject().start(true)).factory.name).toBe(
    "Direct thread",
  );
  writeFileSync(join(file, "..", "..", "CLAUDE.md"), "a".repeat(65537));
  expect(() => inspectProject().start(true)).toThrow(/CLAUDE.md/);
});

it("rejects untrusted credential names and non-loopback HTTP before connecting", async () => {
  const tokenKey = "FACTORY_CODE_TOKEN_TEST";
  const call = runnerClient(new Map([[tokenKey, "fixture"]]));
  const body = RunnerRequest.cases.Inspect.make({ project: "test" });
  await expect(
    call({ url: "http://example.org", tokenKey }, body),
  ).rejects.toThrow(/HTTPS/);
  await expect(
    call({ url: "https://user@example.org", tokenKey }, body),
  ).rejects.toThrow(/HTTPS/);
  await expect(
    call({ url: "https://example.org", tokenKey: "GH_TOKEN" }, body),
  ).rejects.toThrow();
});
