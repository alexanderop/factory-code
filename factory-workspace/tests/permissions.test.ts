import { it, expect, vi } from "vitest";
import {
  threadMode,
  canChooseMode,
} from "../src/features/permissions/state.ts";
import { Action, Run } from "../shared/contracts.ts";
import { defaultPermission, localPermissions } from "../shared/permissions.ts";
import { permissionService } from "../server/features/runs/permissions.ts";
import {
  claudeModes,
  codexApprovals,
  codexPolicy,
  matchesPolicy,
} from "../server/adapters/agents/permissions.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import {
  notificationGate,
  noticeRun,
} from "../src/features/notifications/state.ts";
import {
  fresh,
  currentDrafts,
  initial,
  activeDraft,
} from "../src/app/model.ts";

const run = Run.make({
  id: "work",
  project: "p",
  title: "Test",
  provider: "codex",
  model: "",
  branch: "topic",
  cwd: "",
  base: "",
  status: "running",
  stage: "code",
  diff: "",
  created: 1,
  updated: 1,
  archived: false,
  factory: chatFactory("codex"),
  entries: [],
  permission: "supervised",
});

const detail = {
  title: "Bash",
  details: "pnpm test",
  scope: "workspace",
  reason: "Check work",
  session: false,
};

function fixture(base: Run = run) {
  let current = base;

  const service = permissionService({
    get: () => current,
    save: (r) => {
      current = r;
    },
  });

  const controller = new AbortController();
  const channel = service.open(run.id, controller.signal, "tester", "codex");

  const allow = (key: string, id = run.id) =>
    service.decide(
      Action.cases.DecidePermission.make({ id, key, choice: "allow" }),
    );

  return { current: () => current, service, channel, controller, allow };
}

it("binds approvals to a single invocation, single thread and single answer", () => {
  const { current, channel, controller, service, allow } = fixture();
  const reply = vi.fn();
  const changed = vi.fn();
  const unsubscribe = service.subscribe(changed);
  channel.request(detail, reply);
  const [{ key }] = service.snapshot();
  expect(() => allow(key, "wrong")).toThrow(/expired/);
  expect(() =>
    service.decide(
      Action.cases.DecidePermission.make({
        id: run.id,
        key,
        choice: "session",
      }),
    ),
  ).toThrow(/one-time/);
  expect(reply).not.toHaveBeenCalled();
  allow(key);
  expect(reply).toHaveBeenCalledExactlyOnceWith("allow");
  expect(() => allow(key)).toThrow(/expired/);
  expect(JSON.stringify(current())).not.toContain("pnpm test");
  channel.request(detail, reply);
  const [second] = service.snapshot();
  controller.abort();
  expect(service.snapshot()).toEqual([]);
  expect(() => allow(second.key)).toThrow(/expired/);
  expect(() => channel.request(detail, reply)).toThrow();
  expect(changed).toHaveBeenCalledTimes(4);
  unsubscribe();
});

it("limits outstanding requests independently of the number already answered", () => {
  const { service, channel, allow } = fixture();

  for (let i = 0; i < 15; i++) {
    channel.request(detail, vi.fn());
    allow(service.snapshot()[0].key);
  }

  expect(() =>
    channel.request({ ...detail, details: "x".repeat(131073) }, vi.fn()),
  ).toThrow();

  for (let i = 0; i < 12; i++) channel.request(detail, vi.fn());
  expect(() => channel.request(detail, vi.fn())).toThrow();
  channel.close();
  expect(service.snapshot()).toHaveLength(0);
});

it("refuses unsupported and stale mode changes while preserving project overrides", () => {
  const settings = {
    permissions: { mode: "supervised", projects: { p: "auto" } },
  } as const;

  expect(defaultPermission(settings, "p")).toBe("auto");
  expect(defaultPermission(settings, "other")).toBe("supervised");
  expect(defaultPermission({}, "p")).toBe("standard");
  expect(localPermissions({ ...run, design: "project" })).toBe(false);
  expect(localPermissions({ ...run, id: "remote-1" })).toBe(false);

  const request = Action.cases.SetPermission.make({
    id: run.id,
    mode: "edits",
    expected: "supervised",
  });

  expect(() => fixture().service.change(request)).toThrow(/Finish/);
  const { service, current } = fixture({ ...run, status: "completed" });
  service.change(request);
  expect(current().permission).toBe("edits");
  expect(() => service.change(request)).toThrow(/changed/);
});

it("keeps a permission choice with the unsent draft and resets it on project switch", () => {
  const m = {
    ...initial,
    project: "p",
    draft: "test",
    draftPermission: "supervised" as const,
  };

  expect(currentDrafts(m)[activeDraft(m)].permission).toBe("supervised");
  const remote = { ...m, runner: "studio" };
  expect(canChooseMode(remote)).toBe(false);
  expect(threadMode(remote)).toBe("standard");
  const privileged = { ...remote, runnerPermission: "full" as const };
  expect(threadMode(privileged)).toBe("full");
  expect(currentDrafts(privileged)[activeDraft(m)].permission).toBe(
    "supervised",
  );
  expect(threadMode(fresh(privileged, "second"))).toBe("standard");
  const next = fresh(m, "second");
  expect(next.draftPermission).toBeNull();
  expect(fresh(next, "p").draftPermission).toBe("supervised");
});

it("requires the actual Codex sandbox and reviewer to match the selected mode", () => {
  const response = {
    approvalPolicy: "untrusted",
    approvalsReviewer: "user",
    sandbox: { type: "readOnly" },
  };

  expect(matchesPolicy("supervised", response)).toBe(true);
  expect(
    matchesPolicy("supervised", {
      ...response,
      sandbox: { type: "workspaceWrite" },
    }),
  ).toBe(false);
  expect(
    matchesPolicy("auto", {
      approvalPolicy: "on-request",
      approvalsReviewer: "user",
      sandbox: { type: "workspaceWrite" },
    }),
  ).toBe(false);
  expect(matchesPolicy("edits", undefined)).toBe(false);
  expect(codexPolicy("standard", "read-only")).toEqual({
    sandbox: "read-only",
    approvalPolicy: "never",
  });
  expect(claudeModes).toMatchObject({
    supervised: "default",
    edits: "acceptEdits",
    auto: "auto",
    full: "bypassPermissions",
  });
});

it("rejects foreign Codex turns and removes requests resolved by the server", () => {
  const { channel, service, allow } = fixture();
  const send = vi.fn();
  const adapter = codexApprovals(channel.request, send);
  const method = "item/commandExecution/requestApproval";

  const params = {
    command: "git status",
    threadId: "t",
    turnId: "turn",
    itemId: "i",
    availableDecisions: ["accept", "decline"],
  };

  expect(adapter.handle(1, method, params, "other", "turn")).toBe(false);
  expect(adapter.handle(1, method, params, "t", "other")).toBe(false);
  expect(adapter.handle(1, method, params, "t", "turn")).toBe(true);
  expect(adapter.handle(1, method, params, "t", "turn")).toBe(true);
  expect(service.snapshot()).toHaveLength(1);
  const [job] = service.snapshot();
  expect(job.session).toBe(false);
  const gate = notificationGate();
  gate.observe([run], 1);
  const transient = noticeRun(run, { approvals: [job] });
  expect(gate.observe([transient], 2).ready).toEqual([
    { id: run.id, key: job.key, kind: "waiting" },
  ]);
  expect(gate.observe([transient], 3).ready).toEqual([]);
  adapter.observe("serverRequest/resolved", { requestId: 1 });
  expect(() => allow(job.key)).toThrow(/expired/);
  expect(send).not.toHaveBeenCalled();
});

it("validates MCP form responses before sending and keeps invalid answers pending", () => {
  const { channel, service } = fixture();
  const send = vi.fn();
  const approvals = codexApprovals(channel.request, send);

  const request = {
    threadId: "thread",
    turnId: "turn",
    serverName: "tasks",
    mode: "form",
    message: "Pick a project",
    requestedSchema: {
      type: "object",
      properties: { project: { type: "string", enum: ["app", "web"] } },
      required: ["project"],
    },
  };

  expect(
    approvals.handle(
      7,
      "mcpServer/elicitation/request",
      request,
      "thread",
      "turn",
    ),
  ).toBe(true);
  const job = service.snapshot()[0];
  expect(job.form).toBe(true);

  const reply = (answer: string) =>
    service.decide(
      Action.cases.DecidePermission.make({
        id: run.id,
        key: job.key,
        choice: "allow",
        answer,
      }),
    );

  expect(() => reply('{"project":"other"}')).toThrow();
  expect(() => reply("{}")).toThrow();
  expect(send).not.toHaveBeenCalled();
  reply('{"project":"web"}');
  expect(send).toHaveBeenCalledWith({
    id: 7,
    result: { action: "accept", content: { project: "web" } },
  });
  expect(service.snapshot()).toEqual([]);
});

it("applies editable rules to identical input and scope only", async () => {
  const { current, channel, service } = fixture();
  const reply = vi.fn();
  channel.request(detail, reply);
  service.decide(
    Action.cases.DecidePermission.make({
      id: run.id,
      key: service.snapshot()[0].key,
      choice: "allow",
      remember: true,
    }),
  );
  const key = current().toolRules![0].key;
  channel.request({ ...detail, scope: "another project" }, vi.fn());
  channel.request(detail, reply);
  await Promise.resolve();
  expect(reply).toHaveBeenCalledTimes(2);
  expect(service.snapshot()).toHaveLength(1);

  for (const decision of ["deny", "ask"] as const) {
    service.change(
      Action.cases.SetPermission.make({
        id: run.id,
        mode: "supervised",
        expected: "supervised",
        editRule: { key, decision },
      }),
    );
    channel.request(detail, reply);
    await Promise.resolve();
  }

  expect(reply).toHaveBeenLastCalledWith("deny");
  expect(service.snapshot()).toHaveLength(2);
});

it("asks again when Codex changes environment or expands an approved command's permissions", async () => {
  const { channel, service } = fixture();
  const send = vi.fn();
  const adapter = codexApprovals(channel.request, send);

  const base = {
    threadId: "t",
    turnId: "turn",
    command: "pnpm test",
    environmentId: "local",
  };

  const method = "item/commandExecution/requestApproval";
  adapter.handle(1, method, { ...base, itemId: "one" }, "t", "turn");
  service.decide(
    Action.cases.DecidePermission.make({
      id: run.id,
      key: service.snapshot()[0].key,
      choice: "allow",
      remember: true,
    }),
  );
  adapter.handle(
    2,
    method,
    { ...base, itemId: "two", environmentId: "remote" },
    "t",
    "turn",
  );
  adapter.handle(
    3,
    method,
    {
      ...base,
      itemId: "three",
      additionalPermissions: { network: { enabled: true } },
    },
    "t",
    "turn",
  );
  adapter.handle(4, method, { ...base, itemId: "four" }, "t", "turn");
  await Promise.resolve();
  expect(send.mock.calls.map(([r]) => r.id)).toEqual([1, 4]);
  expect(service.snapshot()).toHaveLength(2);
  expect(JSON.stringify(service.snapshot())).toContain("network");
});
