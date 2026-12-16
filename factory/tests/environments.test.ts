import { it, expect, afterEach } from "vitest";
import { Schema as S, Effect, Exit, Scope } from "effect";
import { mkdtempSync, rmSync, appendFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeEngine } from "../server/application.ts";
import { localAdapters } from "../server/engine.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample } from "./example.ts";
import { inspect } from "../server/adapters/workspace.ts";
import { once } from "node:events";
import type { Agent } from "../server/ports.ts";
import { hostedRuns } from "../server/features/runner/hosted.ts";
import { runnerHost } from "../server/adapters/http/runner.ts";
import { uploads } from "../server/adapters/uploads.ts";
import { Attachment } from "../shared/uploads.ts";
import { RemoteInfo } from "../shared/contracts.ts";
import { runnerStamp } from "../server/features/runner/protocol.ts";
import { runnerTransfers } from "../server/features/runner/transfers.ts";
import {
  restoreFiles,
  translated,
  transfer,
} from "../server/features/runner/inputs.ts";
import {
  RunnerRequest,
  RunnerSnapshot,
  RunnerPulse,
} from "../shared/runner.ts";
import { Action, localFactoryReady, permitted } from "../shared/contracts.ts";
import { runnerClient } from "../server/adapters/runner-client.ts";

const cleanup: (() => void)[] = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function setup(invoke: Agent = async () => "Direct success") {
  const dir = mkdtempSync(join(tmpdir(), "factory-code-profiles-"));
  const repo = initExample(dir);
  const store = openStore(dir, ["codex"]);
  const scope = Effect.runSync(Scope.make());

  const engine = makeEngine(
    {
      store,
      ...localAdapters(store.home, new Map(), invoke),
    },
    scope,
  );

  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    Effect.runSync(Scope.close(scope, Exit.void));
    store.close();
  }

  cleanup.push(() => {
    close();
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

  return { file, inspectProject, store, engine, repo, dir, close };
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

it("streams authenticated transfers into the intended thread and refuses foreign receipts, stale messages and unsupported clients", async () => {
  const { engine, repo, dir, store } = setup();
  const storage = uploads(store.home);
  const local = uploads(join(dir, "desktop"));
  const tokenKey = "FACTORY_CODE_TOKEN_TEST";
  const token = crypto.randomUUID();
  const host = runnerHost(engine, { demo: repo }, token, false, storage);
  host.listen(0, "127.0.0.1");
  await once(host, "listening");
  cleanup.push(() => {
    host.close();
    host.closeAllConnections();
  });
  const address = host.address();

  if (!address || S.is(S.String)(address))
    throw Error("Server failed to start.");
  const env = { url: "http://127.0.0.1:" + address.port, tokenKey };
  const call = runnerClient(new Map([[tokenKey, token]]), local);
  const project = "demo";

  const info = S.decodeUnknownSync(RemoteInfo)(
    await call(env, RunnerRequest.cases.Inspect.make({ project })),
  );

  expect(info.interactive).toBe(true);

  const id = "remote-" + crypto.randomUUID(),
    other = "remote-" + crypto.randomUUID();

  async function* bytes() {
    yield Buffer.from("data");
  }

  const file = await local.save(bytes(), "notes.txt", 4);
  const upload = RunnerRequest.cases.Upload.make({ id, project, file });
  await expect(
    runnerClient(new Map([[tokenKey, "wrong"]]), local)(env, upload),
  ).rejects.toThrow(/authentication/);
  await expect(call(env, { ...upload, project: "unknown" })).rejects.toThrow(
    /destination/,
  );
  await expect(
    call(env, { ...upload, file: { ...file, name: "different" } }),
  ).rejects.toThrow(/details changed/);
  const receipt = S.decodeUnknownSync(Attachment)(await call(env, upload));
  expect(receipt.id).not.toEqual(file.id);

  const start = RunnerRequest.cases.Start.make({
    id,
    project,
    head: info.head,
    revision: info.revision,
    provider: "codex",
    model: "",
    prompt: "Test transfer",
    direct: true,
    attachments: [receipt],
    options: { streamCodex: false, steerClaude: false },
  });

  await expect(call(env, { ...start, id: other })).rejects.toThrow(
    /different runner thread/,
  );
  expect(store.state().runs).toEqual([]);
  await call(env, start);
  await expect(call(env, start)).rejects.toThrow(/already submitted/);
  await expect.poll(() => store.get(id).status).toBe("completed");
  const status = RunnerRequest.cases.Status.make({ project, id });
  const fresh = S.decodeUnknownSync(RunnerSnapshot)(await call(env, status));
  expect(fresh.entries[0].attachments).toEqual([receipt]);
  expect(() => restoreFiles(fresh)).toThrow(/unknown file/);
  expect(
    restoreFiles(fresh, { [receipt.id]: file }).entries[0].attachments,
  ).toEqual([file]);
  const stamp = runnerStamp(fresh);
  const light = await call(env, { ...status, stamp });
  expect(S.is(RunnerPulse)(light)).toBe(true);
  expect(light).not.toHaveProperty("entries");

  const action = Action.cases.Start.make({
    from: id,
    project,
    revision: "",
    provider: "codex",
    model: "",
    prompt: "Follow-up",
  });

  const follow = RunnerRequest.cases.Input.make({
    id,
    project,
    version: fresh.updated,
    action,
  });

  await expect(
    call(env, { ...follow, action: { ...action, from: other } }),
  ).rejects.toThrow(/Invalid runner input/);
  await expect(
    call(env, { ...follow, action: { ...action, threadAccess: ["another"] } }),
  ).rejects.toThrow(/thread references/);
  await expect(call(env, { ...follow, version: 0 })).rejects.toThrow(/changed/);
  await call(env, follow);
  await expect(call(env, follow)).rejects.toThrow(/changed/);
  await expect.poll(() => store.get(id).status).toBe("completed");
  expect(
    store.get(id).entries.filter((e) => e.kind === "request"),
  ).toHaveLength(2);

  const legacy = RunnerRequest.cases.Start.make({
    id: other,
    project,
    head: info.head,
    revision: info.revision,
    provider: "codex",
    model: "",
    prompt: "Older desktop",
    direct: true,
  });

  await call(env, legacy);
  await expect.poll(() => store.get(other).status).toBe("completed");
  await expect(
    call(env, { ...follow, id: other, action: { ...action, from: other } }),
  ).rejects.toThrow(/Invalid runner input/);
  await expect(call(env, { ...upload, id: other })).rejects.toThrow(
    /cannot receive/,
  );
}, 15000);

it("negotiates runner modes and binds each decision to its live worker", async () => {
  const answers: string[] = [];

  const { store, repo, engine } = setup(async (...args) => {
    const control = args[8];

    if (!control?.permission) throw Error("Missing channel");

    return new Promise<string>((resolve) =>
      control.permission?.(
        {
          title: "Bash",
          details: "private command",
          scope: "host",
          reason: "Review",
          session: false,
        },
        (choice) => {
          answers.push(choice);
          resolve("Reviewed");
        },
      ),
    );
  });

  const project = "demo",
    id = "remote-" + crypto.randomUUID();

  const host = (full = false) =>
    hostedRuns(
      engine,
      { demo: repo },
      false,
      () => "head",
      uploads(store.home).verify,
      full,
    );

  const { handle } = host();
  const inspect = RunnerRequest.cases.Inspect.make({ project });
  const info = S.decodeUnknownSync(RemoteInfo)(await handle(inspect));
  expect(info.permissionModes).toEqual([
    "standard",
    "supervised",
    "edits",
    "auto",
  ]);

  const start = RunnerRequest.cases.StartControlled.make({
    id,
    project,
    head: info.head,
    revision: info.revision,
    provider: "codex",
    model: "",
    prompt: "Review access",
    direct: true,
    options: { streamCodex: false, steerClaude: false },
    permission: "supervised",
  });

  await expect(handle({ ...start, permission: "full" })).rejects.toThrow(
    /disabled/,
  );
  await handle(start);
  await expect.poll(() => engine.permissions.snapshot().length).toBe(1);
  const run = store.get(id);

  const poll = RunnerRequest.cases.Status.make({
    project,
    id,
    stamp: runnerStamp(run),
  });

  const pulse = S.decodeUnknownSync(RunnerPulse)(await handle(poll));
  const key = pulse.approvals?.[0]?.key ?? "";
  expect(pulse.approvals?.[0]?.details).toBe("private command");
  expect(JSON.stringify(run)).not.toContain("private command");

  const action = Action.cases.DecidePermission.make({
    id,
    key,
    choice: "allow",
  });

  const decision = RunnerRequest.cases.Controlled.make({
    id,
    project,
    version: run.updated,
    action,
  });

  await expect(
    handle(
      RunnerRequest.cases.Input.make({
        id,
        project,
        version: run.updated,
        action,
      }),
    ),
  ).rejects.toThrow(/permissions changed/);
  await expect(
    handle({ ...decision, action: { ...action, id: "other" } }),
  ).rejects.toThrow(/Invalid runner input/);
  await expect(
    handle({ ...decision, action: { ...action, choice: "session" } }),
  ).rejects.toThrow(/one-time/);
  await expect(
    handle({ ...decision, action: { ...action, key: crypto.randomUUID() } }),
  ).rejects.toThrow(/expired/);
  expect(answers).toEqual([]);
  await handle(decision);
  await expect(handle(decision)).rejects.toThrow(/expired/);
  await expect.poll(() => store.get(id).status).toBe("completed");
  expect(answers).toEqual(["allow"]);
  expect(JSON.stringify(await handle(poll))).not.toContain("private command");

  const change = RunnerRequest.cases.Controlled.make({
    id,
    project,
    version: store.get(id).updated,
    action: Action.cases.SetPermission.make({
      id,
      expected: "supervised",
      mode: "full",
    }),
  });

  await expect(handle({ ...change, version: run.updated })).rejects.toThrow(
    /current permissions/,
  );
  await expect(handle(change)).rejects.toThrow(/disabled/);
  const enabled = host(true);
  await enabled.handle(change);
  expect(store.get(id).permission).toBe("full");
  await expect(
    handle({
      ...decision,
      version: store.get(id).updated,
      action: Action.cases.Start.make({
        project,
        from: id,
        provider: "codex",
        model: "",
        revision: "",
        prompt: "Follow-up",
      }),
    }),
  ).rejects.toThrow(/disabled/);
  expect(store.get(id).status).toBe("completed");
}, 15000);

it("keeps per-question file boundaries intact during translation", () => {
  const files = ["one", "two", "three"].map((id) => ({
    id,
    name: id,
    size: 2,
    type: "text/plain",
  }));

  const remote = files.map((f) => ({ ...f, id: "runner-" + f.id }));

  const action = Action.cases.ReplyQuestion.make({
    key: "q",
    mode: "reply",
    token: "",
    id: "r",
    version: 42,
    answers: [files.slice(0, 2), [], files.slice(2)].map((attachments) => ({
      text: "See attached",
      choices: [],
      attachments,
    })),
  });

  const mapped = translated(action, remote);

  if (!Action.guards.ReplyQuestion(mapped))
    throw Error("Wrong runner command.");
  expect(mapped.answers.map((a) => a.attachments)).toEqual([
    remote.slice(0, 2),
    [],
    remote.slice(2),
  ]);
});

it("ignores late receipts after a transfer is cancelled and retires the token", async () => {
  const jobs = runnerTransfers();
  let token = "";
  let count = 0;

  const stop = jobs.subscribe((items) => {
    count = items.length;

    if (items[0]) token = items[0].token;
  });

  const upload = {
    id: crypto.randomUUID(),
    size: 30,
    name: "report.txt",
    type: "text/plain",
  };

  const seen: string[] = [];
  await expect(
    transfer(
      async (_env, request, signal, progress) => {
        if (!RunnerRequest.guards.Upload(request))
          throw Error("Unexpected request");
        seen.push(request.file.id);
        progress?.(15);
        expect(count).toBe(1);
        expect(jobs.cancel("unknown")).toBe(false);
        expect(signal?.aborted).toBe(false);
        expect(jobs.cancel(token)).toBe(true);
        expect(signal?.aborted).toBe(true);

        return { ...upload, id: crypto.randomUUID() };
      },
      jobs,
      { url: "", name: "Team", tokenKey: "" },
      "remote-test",
      "demo",
      [upload, { ...upload, id: crypto.randomUUID() }],
    ),
  ).rejects.toThrow("Transfer cancelled");
  expect(seen).toEqual([upload.id]);
  expect(count).toBe(0);
  expect(jobs.cancel(token)).toBe(false);
  stop();
});

it("recovers only the reviewed remote rewind after a lost reply and desktop restart", async () => {
  const host = setup();
  const client = setup();
  const { project } = client.inspectProject();

  const alias = "demo",
    id = "remote-" + crypto.randomUUID();

  const runner = hostedRuns(
    host.engine,
    { demo: host.repo },
    false,
    () => "head",
    uploads(host.store.home).verify,
    false,
    undefined,
    false,
    undefined,
    true,
  );

  const info = S.decodeUnknownSync(RemoteInfo)(
    await runner.handle(RunnerRequest.cases.Inspect.make({ project: alias })),
  );

  await runner.handle(
    RunnerRequest.cases.Start.make({
      id,
      project: alias,
      revision: info.revision,
      head: info.head,
      provider: "codex",
      model: "",
      prompt: "Review me",
      direct: true,
    }),
  );
  await expect.poll(() => host.store.get(id).status).toBe("completed");
  const fresh = host.store.get(id);
  const paired = { workspace: true, streamCodex: false, steerClaude: false };
  host.store.save({ ...fresh, paired });
  client.store.setEnvironments([
    {
      id: "remote",
      projects: { [project.id]: alias },
      capabilities: {},
      url: "http://127.0.0.1:1234",
      name: "Team",
      tokenKey: "FACTORY_CODE_TOKEN_TEST",
    },
  ]);
  client.store.save({
    ...fresh,
    project: project.id,
    cwd: "",
    paired,
    remote: {
      name: "Team",
      environment: "remote",
      interactive: true,
      project: alias,
      version: fresh.updated,
      notice: "",
    },
  });
  let drop = false;

  const desktop = (store: ReturnType<typeof openStore>) => {
    const scope = Effect.runSync(Scope.make());
    cleanup.push(() => Effect.runSync(Scope.close(scope, Exit.void)));

    return makeEngine(
      {
        store,
        ...localAdapters(store.home, new Map()),
        runner: async (_, request) => {
          if (drop && RunnerRequest.guards.Status(request)) {
            drop = false;
            throw Error("Lost status");
          }

          const reply = await runner.handle(request);

          return S.decodeUnknownSync(S.Json)(JSON.parse(JSON.stringify(reply)));
        },
      },
      scope,
    );
  };

  const before = desktop(client.store);

  const plan = await before.handle(
    Action.cases.CheckRewind.make({ id, index: 0, version: fresh.updated }),
  );

  if (!("rewindPlan" in plan) || !plan.rewindPlan)
    throw Error("Missing rewind plan.");
  drop = true;
  await expect(
    before.handle(
      Action.cases.Rewind.make({
        id,
        token: plan.rewindPlan.token,
        files: false,
      }),
    ),
  ).rejects.toThrow("Lost status");
  expect(host.store.get(id).entries).toHaveLength(0);
  client.close();
  const restarted = openStore(client.store.home, ["codex"]);
  cleanup.push(() => restarted.close());
  const after = desktop(restarted);
  const refresh = Action.cases.RefreshRunner.make({ id });
  const committed = host.store.get(id);
  host.store.save({ ...committed, rewindReceipt: crypto.randomUUID() });
  await expect(after.handle(refresh)).rejects.toThrow("Unexpected remote run");
  expect(restarted.get(id).entries.length).toBeGreaterThan(0);
  host.store.save(committed);
  await after.handle(refresh);
  expect(restarted.get(id).entries).toHaveLength(0);
  expect(restarted.get(id).rewindDraft?.prompt).toEqual("Review me");
});

it("passes an ACP catalog lookup to the registered runner without opening a thread", async () => {
  const host = setup();
  const acp = { provider: "copilot" as const, model: "demo" };

  const runner = hostedRuns(
    host.engine,
    { demo: host.repo },
    false,
    () => "head",
    uploads(host.store.home).verify,
    false,
    undefined,
    false,
    async (refresh, lookup) => {
      expect(lookup).toEqual(acp);

      return { refresh, models: [], warnings: ["Sign in"] };
    },
  );

  const response = await runner.handle(
    RunnerRequest.cases.Models.make({ project: "demo", refresh: true, acp }),
  );

  expect(response).toEqual({
    refresh: true,
    models: [],
    warnings: ["Sign in"],
  });
  expect(host.store.state().runs).toHaveLength(0);
});
