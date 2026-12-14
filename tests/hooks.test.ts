import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { readFactory, revision } from "../server/adapters/projects/factory.ts";
import { withHooks } from "../server/features/runs/hooks.ts";
import { git } from "../server/adapters/workspace.ts";

const roots: string[] = [];

afterEach(() => {
  for (const dir of roots.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "factory-hooks-"));
  roots.push(dir);
  git(dir, "init", "-b", "main");
  git(dir, "remote", "add", "origin", "https://github.com/acme/app.git");
  cpSync("starter", join(dir, "factory"), { recursive: true });

  const base = readFileSync("starter/factory.yaml", "utf8").replace(
    "repositories: []",
    "repositories: [{owner: acme, name: app}]",
  );

  const source = {
    format: "factory-code",
    repository: { owner: "acme", name: "app" },
    path: "guards",
    strict: true,
  };

  const policy = join(dir, "guards", "hooks.yaml");
  mkdirSync(join(dir, "guards"));
  writeFileSync(policy, "afterWorker: [{name: Guard, protect: [factory/]}]");

  const load = (overrides = {}, manifest = base) =>
    readFactory(
      dir,
      manifest + "\nhooks: " + JSON.stringify([{ ...source, ...overrides }]),
    )!;

  return { dir, base, policy, load, source };
}

it("replaces defaults per worker, appends the factory and snapshots the rules", async () => {
  const { dir, base, load, policy, source } = fixture();
  const file = join(dir, "factory/workers/developer/worker.md");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace("---", "---\nhooks: []"),
  );

  const doc = base.replace(
    "workerDefaults:",
    "workerDefaults:\n  hooks: " + JSON.stringify([source]),
  );

  const f = load({}, doc);
  expect(f.warning).toBe("");
  const developer = f.workers.find((w) => w.id === "developer")!;
  expect(developer.hooks?.map((h) => h.scope)).toEqual(["factory"]);
  expect(
    f.workers.find((w) => w.id === "reviewer")?.hooks?.map((h) => h.scope),
  ).toEqual(["workerDefaults", "factory"]);
  writeFileSync(policy, "afterWorker: [{name: Read-only, allowOnly: []}]");
  expect(revision(load({}, doc))).not.toBe(revision(f));
  await expect(
    withHooks(
      developer,
      () => () => new Set(["src/app.ts"]),
      vi.fn(),
      async () => "ok",
    ),
  ).resolves.toBe("ok");
  await expect(
    withHooks(
      developer,
      () => () => new Set(["factory/factory.yaml"]),
      vi.fn(),
      async () => "ok",
    ),
  ).rejects.toThrow("Guard denied");
});

it("rejects unsupported capabilities, ambiguous or unsafe references and obsolete versions", () => {
  const { dir, base, load } = fixture();
  expect(() => readFactory(dir, base.replace("0.2.0", "0.1"))).toThrow(
    /schemaVersion/,
  );
  expect(() => load({ format: "cursor", strict: false })).toThrow(
    /Unsupported hook/,
  );
  expect(() => load({ format: "sketchcast" })).toThrow(/Unsupported hook/);
  expect(() => load({ repository: { owner: "other", name: "app" } })).toThrow(
    /attached checkout/,
  );
  expect(() =>
    load(
      {},
      base.replace(
        "name: app}]",
        "name: app, codeForge: github}, {owner: acme, name: app, codeForge: gitlab}]",
      ),
    ),
  ).toThrow(/attached checkout/);
  expect(() => load({ path: "guards/../guards" })).toThrow(/directory/);
  expect(() => load({ repository: undefined, path: "guards" })).toThrow(
    /directory/,
  );
  expect(() => load({ repository: undefined, path: "/tmp" })).toThrow(
    /trusted project/,
  );
  expect(() =>
    load({
      repository: undefined,
      path: join(dir, "guards"),
      allowDeferred: true,
    }),
  ).toThrow();
  expect(
    load({ repository: undefined, path: join(dir, "guards") }).workers[0].hooks,
  ).toHaveLength(1);
  symlinkSync(join(dir, "guards"), join(dir, "alias"));
  expect(() => load({ path: "alias" })).toThrow(/symlink/);
});

it("reports non-strict load errors and enforces explicit denials even when non-strict", async () => {
  const { policy, load } = fixture();
  const log = vi.fn();
  const invoke = vi.fn(async () => "report");
  const soft = load({ strict: false }).workers[0];
  await expect(withHooks(soft, undefined, log, invoke)).rejects.toThrow(
    /cannot enforce/,
  );
  expect(invoke).not.toHaveBeenCalled();
  await expect(
    withHooks(soft, () => () => new Set(["factory/secret"]), log, invoke),
  ).rejects.toThrow(/denied/);

  const broken = () => {
    throw Error("disk");
  };

  await expect(withHooks(soft, broken, log, invoke)).resolves.toBe("report");
  await expect(
    withHooks(load().workers[0], () => broken, log, invoke),
  ).rejects.toThrow(/disk/);
  writeFileSync(
    policy,
    "afterWorker: [{name: Guard, protect: [factory/], command: unknown}]",
  );
  expect(() => load()).toThrow(/failed to load/);
  await withHooks(load({ strict: false }).workers[0], undefined, log, invoke);
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining("failed to load"),
    "warning",
  );
});
