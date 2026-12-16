import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi } from "vitest";
import { canTransferSession } from "../shared/sessions.ts";
import { prepareSession } from "../server/adapters/sessionTransfer.ts";
import { SessionArchive } from "../shared/sessionTransfer.ts";
import { Run } from "../shared/contracts.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { sessionUsage } from "../server/domain/sessionUsage.ts";
import { entry } from "../server/features/runs/events.ts";
import {
  nativeSession,
  claudeSession,
  MissingSession,
} from "../server/adapters/agents/nativeSession.ts";

const id = crypto.randomUUID();
const one = entry("", "request", "First");
const two = entry("", "request", "Follow up");

const answered = {
  ...entry("chat", "result", "Reply"),
  session: "started" as const,
};

const base = Run.make({
  id: "thread",
  project: "p",
  title: "Test",
  provider: "claude-code",
  model: "",
  branch: "topic",
  cwd: "",
  base: "",
  status: "running",
  stage: "chat",
  diff: "",
  created: 1,
  updated: 1,
  archived: false,
  factory: chatFactory("claude-code"),
  entries: [one, answered, two],
  permission: "supervised",
  nativeSession: {
    id,
    owner: "thread",
    provider: "claude-code",
    request: 0,
    permission: "supervised",
    goalToken: "",
    workspace: "",
    project: "p",
  },
});

it("limits saved provider sessions to the matching thread, workspace and permission scope", () => {
  const report = vi.fn();
  const next = nativeSession(base, true, report);
  expect(next?.resume).toBe(id);
  expect(next?.confirm(crypto.randomUUID())).toBe(false);
  expect(report).not.toHaveBeenCalled();
  expect(nativeSession(base, false, report)).toBeUndefined();
  expect(
    nativeSession({ ...base, provider: "factory" }, true, report),
  ).toBeUndefined();

  const boundaries: Partial<Run>[] = [
    { id: "fork" },
    {
      nativeSession: {
        ...base.nativeSession!,
        account: "different-account",
        interrupted: true,
      },
    },
    { provider: "codex" },
    { project: "other" },
    { workspaceVersion: "moved" },
    { permission: "edits" },
    {
      entries: [
        one,
        answered,
        { ...entry("", "log", "New session"), newSession: true },
        two,
      ],
    },
    {
      entries: [
        one,
        answered,
        { ...entry("", "request", "/compact"), compactRequest: true },
        two,
      ],
    },
    { entries: [one, entry("", "error", "Unavailable"), two] },
    { entries: [one, answered, entry("", "request", "Intervening"), two] },
    { nativeSession: { ...base.nativeSession!, id: "other.jsonl" } },
    { nativeSession: { ...base.nativeSession!, goalToken: "previous" } },
  ];

  for (const change of boundaries)
    expect(
      nativeSession({ ...base, ...change }, true, report)?.resume,
    ).toBeUndefined();
});

it("does not replay a Claude request once a session started, even after a missing-session error", () => {
  const report = vi.fn();
  const session = nativeSession(base, true, report)!;

  const failure = {
    type: "result",
    subtype: "error_during_execution",
    session_id: id,
    errors: ["No conversation found with session ID: " + id],
    usage: { input_tokens: 0, output_tokens: 0 },
  };

  const opened = claudeSession(session);
  opened.observe({ type: "system", subtype: "init", session_id: id });
  opened.observe(failure);
  expect(opened.failure()).toBeUndefined();
  expect(report).toHaveBeenCalledExactlyOnceWith(
    "",
    undefined,
    undefined,
    undefined,
    { nativeId: id, session: "resumed" },
  );
  const missing = claudeSession(session);
  missing.observe(failure);
  expect(missing.failure()).toBeInstanceOf(MissingSession);
  const ambiguous = claudeSession(session);
  ambiguous.observe({
    ...failure,
    usage: { input_tokens: 1, output_tokens: 0 },
  });
  expect(ambiguous.failure()).toBeUndefined();
});

it("recovers with portable history when an imported Codex rollout has been removed", () => {
  vi.stubEnv("CODEX_HOME", join(tmpdir(), crypto.randomUUID()));

  try {
    const report = vi.fn();

    const session = nativeSession(
      {
        ...base,
        provider: "codex",
        nativeSession: {
          ...base.nativeSession!,
          provider: "codex",
          imported: true,
        },
      },
      true,
      report,
    )!;

    expect(session.resume).toBeUndefined();
    const replacement = crypto.randomUUID();
    expect(session.confirm(replacement)).toBe(true);
    expect(report).toHaveBeenCalledWith("", undefined, undefined, undefined, {
      nativeId: replacement,
      session: "recovered",
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("only offers handoff after a compatible session becomes idle", () => {
  const ready: Run = { ...base, status: "completed", entries: [one, answered] };
  expect(canTransferSession(ready)).toBe(true);

  for (const change of [
    { imported: true },
    { forkAt: "earlier" },
    { request: 4 },
    { goalToken: "goal" },
    { owner: "sibling" },
  ])
    expect(
      canTransferSession({
        ...ready,
        nativeSession: { ...ready.nativeSession!, ...change },
      }),
    ).toBe(false);
  expect(
    canTransferSession({
      ...ready,
      entries: [
        one,
        answered,
        { ...entry("", "log", "Restart"), newSession: true },
      ],
    }),
  ).toBe(false);
});

it("rejects foreign, corrupt or unsafe provider archives before creating a worktree", () => {
  const archive = SessionArchive.make({
    provider: "codex",
    session: id,
    title: "chat",
    model: "gpt-5.4",
    messages: [{ kind: "request", text: "test", time: 1 }],
    data: JSON.stringify({ type: "session_meta", payload: { id } }),
  });

  expect(() => prepareSession("", archive)).not.toThrow();
  expect(() =>
    prepareSession("", { ...archive, provider: "claude-code" }),
  ).toThrow(/Claude/);
  expect(() =>
    prepareSession("", { ...archive, session: crypto.randomUUID() }),
  ).toThrow(/Codex/);
  expect(() => prepareSession("", { ...archive, model: "--flag" })).toThrow(
    /model/,
  );
  expect(() =>
    prepareSession("", { ...archive, data: "private content" }),
  ).toThrow(/^Invalid native transcript\.$/);
});

it("partitions per-model session costs and omits unchanged models", () => {
  const first = {
    model: "alpha",
    input: 10,
    output: 25,
    read: 4,
    write: 6,
    reasoning: 5,
    cost: 0.25,
  };

  const other = { ...first, model: "beta" };
  const added = { ...first, model: "gamma" };
  expect(
    sessionUsage(
      [
        {
          ...first,
          input: 50,
          output: 40,
          read: 9,
          write: 8,
          reasoning: 7,
          cost: 1,
        },
        other,
        added,
      ],
      [first, other],
    ),
  ).toEqual([
    {
      model: "alpha",
      input: 40,
      output: 15,
      read: 5,
      write: 2,
      reasoning: 2,
      cost: 0.75,
    },
    added,
  ]);
  const reset = { ...first, input: 2 };
  expect(sessionUsage([reset], [first])).toEqual([reset]);
  const unnamed = { ...first, model: "" };
  expect(sessionUsage([unnamed], [unnamed])).toEqual([unnamed]);
});

it("only reopens the current provider turn for a recorded continuation", () => {
  const interrupted: Run = {
    ...base,
    nativeSession: { ...base.nativeSession!, request: 2, interrupted: true },
    entries: [...base.entries, entry("chat", "running", "agent")],
    execution: {
      request: 2,
      position: 3,
      phase: "worker",
      recoveries: 1,
      accounts: "default",
      point: null,
      continuing: true,
    },
  };

  expect(nativeSession(interrupted, true, vi.fn())?.resume).toBe(id);
  expect(
    nativeSession({ ...interrupted, execution: null }, true, vi.fn())?.resume,
  ).toBeUndefined();
  expect(
    nativeSession({ ...interrupted, workspaceVersion: "moved" }, true, vi.fn())
      ?.resume,
  ).toBeUndefined();
});
