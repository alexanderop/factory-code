import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { markVisit } from "../server/domain/attention.ts";
import { visit, unread, needsReview } from "../shared/attention.ts";
import { notificationGate } from "../src/features/notifications/state.ts";
import { sidebarService } from "../server/features/runs/sidebar.ts";
import { groupKey, SidebarChange, target } from "../shared/sidebar.ts";
import { groups } from "../src/features/threads/organization.ts";
import { Action, Run, ungrouped } from "../shared/contracts.ts";
import {
  awake,
  defaultThreads,
  day,
  presetTime,
  settingsIssue,
} from "../shared/triage.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { onTimer, resumeThread, snooze } from "../server/domain/triage.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { settlement, timers } from "../server/features/runs/settlement.ts";
import { append, entry } from "../server/features/runs/events.ts";
import { followUp } from "../server/features/runs/queue.ts";
import { findThreads } from "../src/features/threads/search.ts";
import { choose, initial } from "../src/app/model.ts";
import {
  navigateHistory,
  historyTarget,
} from "../src/features/threads/history.ts";

const ref = { repo: "acme/app", number: 3 };

const run = Run.make({
  id: "test",
  project: "p",
  title: "Short task",
  provider: "codex",
  model: "",
  branch: "topic",
  cwd: "",
  base: "",
  status: "completed",
  stage: "",
  diff: "",
  created: 1,
  updated: 10,
  archived: false,
  factory: chatFactory("codex"),
  entries: [],
  pullLinks: { items: [ref], dismissed: [] },
});

it("revisits threads in visit order, skipping unavailable chats and clearing forward on a new path", () => {
  const runs = ["a", "b", "c", "d"].map((id) => ({ ...run, id }));
  const start = { ...initial, data: { ...initial.data, runs } };

  const last = ["a", "c", "b", "d", "d"].reduce(
    (m, id) => choose(m, id),
    choose(start, "a"),
  );

  const previous = navigateHistory(
    {
      ...last,
      data: {
        ...last.data,
        runs: runs.map((r) => ({ ...r, archived: r.id === "b" })),
      },
    },
    "back",
  );

  expect(previous.thread).toBe("c");
  expect(historyTarget(previous, "back")).toBe("a");
  expect(navigateHistory(previous, "forward").thread).toBe("d");
  expect(historyTarget(choose(previous, "a"), "forward")).toBeUndefined();
});

const cleanup: (() => void)[] = [];

afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function fixture(base: Run = run) {
  const home = mkdtempSync(join(tmpdir(), "factory-triage-"));
  let store = openStore(home, ["codex"]);
  cleanup.push(() => {
    store.close();
    rmSync(home, { force: true, recursive: true });
  });
  store.put({
    id: base.project,
    name: "Example",
    path: home,
    branch: "main",
    revision: "one",
    problem: "",
    example: false,
    factory: null,
  });
  store.save(base);

  return {
    store,
    current: () => store.get(run.id),
    restart: () => {
      store.close();
      store = openStore(home, ["codex"]);

      return store;
    },
  };
}

it("parses elapsed durations and local calendar presets separately", () => {
  const now = new Date(2026, 11, 31, 23, 55).getTime();
  expect(presetTime("3 hours", now)).toBe(now + 10800000);
  expect(presetTime("45min", now)).toBe(now + 2700000);
  expect(presetTime("9:00 PM tomorrow", now)).toBe(
    new Date(2027, 0, 1, 21).getTime(),
  );
  expect(presetTime("12 AM tomorrow", now)).toBe(
    new Date(2027, 0, 1).getTime(),
  );
  expect(presetTime("12 pm tomorrow", now)).toBe(
    new Date(2027, 0, 1, 12).getTime(),
  );

  for (const input of [
    "13 PM tomorrow",
    "24:00 tomorrow",
    "noon",
    "-1h",
    "0 minutes",
    "366 days",
    "1 hour and a half",
  ])
    expect(presetTime(input, now)).toBeUndefined();
  expect(settingsIssue(defaultThreads)).toBe("");
  expect(settingsIssue({ ...defaultThreads, presets: ["1h", "1H"] })).toMatch(
    /distinct/,
  );
  expect(settingsIssue({ ...defaultThreads, days: -1 })).toMatch(/days/);
});

it("wakes after a timer and grants a fresh inactivity interval without changing approval versions", () => {
  const { store, current } = fixture(snooze(run, 10 * day, 0, 1));
  timers(store, undefined, 9 * day);
  expect(current().triage?.snooze).toBeTruthy();
  timers(store, undefined, 10 * day);
  expect(current()).toMatchObject({
    updated: 10,
    triage: { snooze: null, woke: 10 * day },
  });
  timers(store, undefined, 17 * day - 1);
  expect(current().organization?.settled).toBeFalsy();
  timers(store, undefined, 17 * day);
  expect(current()).toMatchObject({
    updated: 10,
    organization: { settled: true },
    triage: { reason: "inactive" },
  });
  const reopened = resumeThread(current(), 18 * day);
  expect(onTimer(reopened, defaultThreads, 19 * day, false)).toBe(reopened);
});

it("keeps background output quiet and wakes on new messages, errors and approvals", () => {
  const { store, current } = fixture(
    snooze({ ...run, status: "running" }, null, 0),
  );

  store.save(append(current(), entry("", "log", "testing")));
  expect(current().triage?.snooze).toBeTruthy();
  expect(() => snooze(current(), null, 0)).toThrow(/activity/);
  expect(() => snooze(current(), 1, 1, 2)).toThrow(/future/);
  store.save(
    append(current(), entry("", "gate", "Continue?"), { status: "waiting" }),
  );
  expect(current().triage?.snooze).toBeNull();
  expect(() => snooze(current(), null, 2)).toThrow(/approval/);

  for (const kind of ["result", "error", "request"] as const) {
    const base = { ...current(), status: "running" as const };
    store.save(
      append(
        snooze(base, null, base.entries.length),
        entry("", kind, "new activity"),
      ),
    );
    expect(current().triage?.snooze).toBeNull();
  }
});

it("defers inactivity for open work, pending final watch delivery and explicit overrides", () => {
  const watch = {
    ...ref,
    token: "",
    snapshot: null,
    checked: 0,
    errors: 0,
    commentTurns: 0,
    pending: [],
    stopped: "",
  };

  const blocked: Run[] = [
    { ...run, archived: true },
    { ...run, status: "running" },
    { ...run, status: "waiting" },
    { ...run, organization: { ...ungrouped, pinned: true } },
    { ...run, triage: { ...awake, never: true } },
    {
      ...run,
      queue: {
        revision: 1,
        paused: true,
        items: [{ id: "q", provider: "codex", model: "", prompt: "wait" }],
      },
    },
    { ...run, watches: [watch] },
    { ...run, watches: [{ ...watch, stopped: "merged", pending: ["final"] }] },
    snooze(run, null, 0),
  ];

  for (const r of blocked)
    expect(onTimer(r, defaultThreads, 30 * day, false)).toBe(r);
  expect(onTimer(run, defaultThreads, 30 * day, true)).toBe(run);
  expect(onTimer(run, { ...defaultThreads, days: 0 }, 30 * day, false)).toBe(
    run,
  );
  expect(
    onTimer(run, { ...defaultThreads, keepPulls: true }, 30 * day, false),
  ).toBe(run);
});

const closed = {
  ...ref,
  state: "closed",
  base: { repo: { full_name: "acme/app" } },
  title: "Refactor",
  closed_at: new Date(day).toISOString(),
  merged_at: null,
};

const merged = { ...closed, merged_at: closed.closed_at };

it("checks all linked PRs and respects reopen, follow-up, and merge settings", async () => {
  const { store, current } = fixture(snooze(run, null, 0));
  store.setThreadSettings({
    ...defaultThreads,
    keepPulls: true,
    onMerge: false,
  });
  const check = settlement(store, async () => merged);
  await check();
  expect(current().pullLinks?.items[0].state).toBe("merged");
  expect(current().organization?.settled).toBeFalsy();
  store.setThreadSettings(defaultThreads);
  await check();
  expect(current()).toMatchObject({
    organization: { settled: true },
    triage: { snooze: null, reason: "merged" },
  });
  const settled = current();

  const automatic = followUp(
    run,
    { provider: "codex", model: "", prompt: "PR merged" },
    ["codex"],
    "watch",
  );

  const auto = fixture({ ...automatic, status: "completed" });
  await settlement(auto.store, async () => merged)();
  expect(auto.current().organization?.settled).toBe(true);
  store.save(resumeThread(settled, day + 1));
  await check();
  expect(current().organization?.settled).toBe(false);

  const next = followUp(
    settled,
    { provider: "codex", model: "", prompt: "Continue" },
    ["codex"],
  );

  store.save({ ...next, status: "completed" });
  await check();
  expect(current().organization?.settled).toBe(false);
  expect(current().triage?.reason).toBe("");
});

it("keeps mixed, missing, mismatched and stale PR responses from settling work", async () => {
  const { store, current } = fixture({
    ...run,
    pullLinks: { items: [ref, { ...ref, number: 4 }], dismissed: [] },
  });

  const other = { ...closed, number: 4 };

  for (const response of [
    null,
    closed,
    { ...other, state: "open" },
    { ...other, closed_at: null },
  ]) {
    await settlement(store, async (path) =>
      path.endsWith("/3") ? merged : response,
    )();
    expect(current().organization?.settled).toBeFalsy();
  }

  await settlement(store, async (path) => {
    store.save({ ...current(), organization: { ...ungrouped, pinned: true } });

    return path.endsWith("/3") ? merged : other;
  })();
  expect(current().organization?.settled).toBe(false);
  store.save({ ...current(), organization: ungrouped });
  await settlement(store, async (path) =>
    path.endsWith("/3") ? closed : other,
  )();
  expect(current().triage?.reason).toBe("closed");
});

it("shows a bounded excerpt for the message that completes a thread search", () => {
  const thread = {
    ...run,
    entries: [
      entry("", "request", "Review today's changes"),
      entry("", "result", "x".repeat(90) + "Saved carts" + "y".repeat(100)),
    ],
  };

  const search = (query: string) =>
    findThreads({
      ...initial,
      data: { ...initial.data, runs: [thread] },
      query,
    });

  expect(search('topic "saved carts" review')[0].excerpt).toEqual({
    entry: 1,
    source: "Agent",
    before: "…" + "x".repeat(16),
    query: "Saved carts",
    after: "y".repeat(72) + "…",
  });
  expect(search('topic "saved orders"')).toHaveLength(0);
  expect(search("short")[0].excerpt).toBeUndefined();
});

it("keeps archived threads in run history and out of normal search", () => {
  const model = {
    ...initial,
    data: { ...initial.data, runs: [{ ...run, archived: true }] },
    query: "Short",
  };

  expect(findThreads(model)).toHaveLength(0);
  expect(findThreads({ ...model, modal: "Run history" })).toHaveLength(1);
});

function setupGroup() {
  const { store, current, restart } = fixture();
  const project = store.state().projects[0];
  store.put({ ...project, id: "q", path: join(project.path, "second") });
  store.save({ ...run, id: "second", project: "q", created: 2 });
  store.save({ ...run, id: "third", created: 3 });
  let now = 100;
  const apply = sidebarService(store, () => now);
  const items = () => store.state().runs;
  const get = (id: string) => store.get(id);

  const act = (change: SidebarChange, ids = ["test", "second"]) => {
    const action = Action.cases.Sidebar.make({
      targets: ids.map((id) => target(get(id))),
      change,
    });

    const result = apply(action);

    if (!result.receipt) throw Error("No receipt");

    return result.receipt.token;
  };

  const undo = (...tokens: string[]) =>
    apply(Action.cases.UndoSidebar.make({ tokens }));

  return {
    store,
    current,
    get,
    items,
    act,
    apply,
    undo,
    restart,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const ops = SidebarChange.cases;
const joinRelease = ops.Move.make({ name: "Release" });

it("commits group edits once and rolls back an invalid or stale selection", () => {
  const { store, act, current, get, apply } = setupGroup();
  store.save({ ...get("second"), status: "waiting" });
  let emissions = 0;
  store.subscribe(() => emissions++);
  const old = target(current());
  act(joinRelease);
  expect(emissions).toBe(1);
  expect(get("second").updated).toBe(run.updated);
  expect(groupKey(current())).toBe(groupKey(get("second")));
  expect(() =>
    apply(
      Action.cases.Sidebar.make({
        targets: [old],
        change: ops.Archive.make({}),
      }),
    ),
  ).toThrow(/changed/);
  expect(() => act(ops.Settle.make({ settled: true }))).toThrow(/Finish/);
  expect(() => act(ops.Snooze.make({ until: null }))).toThrow(/approval/);
  expect(current().triage?.snooze).toBeFalsy();
  expect(current().organization?.settled).toBe(false);
  expect(() =>
    store.saveAll([
      { ...current(), archived: true },
      { ...get("third"), project: "missing", id: "missing" },
    ]),
  ).toThrow();
  expect(current().archived).toBe(false);
  expect(emissions).toBe(1);
});

it("renames all open and settled members, ignores archived threads and unpins across project filters without waking", () => {
  const { store, act, current, get } = setupGroup();
  act(joinRelease, ["test", "second", "third"]);
  const group = groupKey(current());
  act(ops.Pin.make({ pinned: true }));
  act(ops.Snooze.make({ until: null }), ["second"]);
  act(ops.Settle.make({ settled: true }), ["third"]);
  store.save({ ...get("third"), id: "archived", archived: true });
  expect(() => act(ops.UnpinAll.make({ group }), ["test"])).toThrow(
    /membership/,
  );
  act(ops.UnpinAll.make({ group }));
  expect(get("second").organization?.pinned).toBe(false);
  expect(get("second").triage?.snooze?.until).toBeNull();
  const rename = ops.Rename.make({ group, name: "Launch" });
  expect(() => act(rename)).toThrow(/membership/);
  act(rename, ["second", "test", "third"]);
  expect(get("third").organization?.group).toBe("Launch");
  expect(get("archived").organization?.group).toBe("Release");
  expect(groupKey(current())).toBe(group);
  act(ops.Ungroup.make({ group }), ["test", "second", "third"]);
  expect(groupKey(current())).toBe("");
  expect(get("second").triage?.snooze?.until).toBeNull();
});

it("inherits the latest snooze on entry, keeps gates awake and creates fresh identities after settlement", () => {
  const { store, current, get, act } = setupGroup();
  act(joinRelease);
  const original = groupKey(current());
  act(ops.Snooze.make({ until: 500 }), ["test"]);
  act(ops.Snooze.make({ until: 800 }), ["second"]);
  act(joinRelease, ["third"]);
  expect(get("third").triage?.snooze?.until).toBe(800);
  store.save({ ...run, id: "waiting", status: "waiting" });
  act(joinRelease, ["waiting"]);
  expect(get("waiting").triage?.snooze).toBeFalsy();
  act(ops.Move.make({ name: "" }), ["waiting"]);
  act(ops.Settle.make({ settled: true }), ["test", "second", "third"]);
  act(joinRelease, ["waiting"]);
  expect(groupKey(get("waiting"))).not.toBe(original);
});

it("orders members by joining time and holds active work with its group when updates reorder the store", () => {
  const { store, act, items, current } = setupGroup();
  act(joinRelease, ["second", "test"]);
  store.save({ ...current(), status: "running", updated: 99 });

  const m = {
    ...initial,
    data: { ...initial.data, runs: items() },
    thread: "test",
  };

  const [first, other] = groups(m);
  expect(first.title).toBe("Active · Release");
  expect(first.rows.map((r) => r.id)).toEqual(["second", "test"]);
  expect(other.rows[0].id).toBe("third");
  expect(
    groups({ ...m, folded: { [first.key]: true } })[0].visible.map((r) => r.id),
  ).toEqual(["test"]);
});

it("undo preserves newer transcript entries, batches matching edits and expires after five seconds", () => {
  const { store, current, get, act, undo, advance } = setupGroup();
  const pin = ops.Pin.make({ pinned: true });
  const a = act(pin, ["test"]);
  const b = act(pin, ["second"]);
  store.save(append(current(), entry("", "log", "newer")));
  advance(4999);
  undo(a, b);
  expect(current().entries[0].text).toBe("newer");
  expect(current().organization?.pinned).toBe(false);
  expect(get("second").organization?.pinned).toBe(false);
  expect(() => undo(a)).toThrow(/ended/);
  const c = act(ops.Archive.make({}));
  advance(5000);
  expect(() => undo(c)).toThrow(/ended/);
  expect(current().archived).toBe(true);
});

it("rejects a conflicting undo atomically, including new members after a rename", () => {
  const { act, current, get, undo } = setupGroup();
  const token = act(joinRelease);
  act(ops.Pin.make({ pinned: true }), ["second"]);
  expect(() => undo(token)).toThrow(/changed/);
  expect(current().organization?.group).toBe("Release");

  const renamed = act(
    ops.Rename.make({ name: "QA", group: groupKey(current()) }),
  );

  act(ops.Move.make({ name: "QA" }), ["third"]);
  expect(() => undo(renamed)).toThrow(/changed/);
  expect(get("second").organization?.group).toBe("QA");
});

it("persists read changes without consuming the approval version or clearing a later result", () => {
  const { store, current } = fixture();
  expect(unread(current())).toBe(false);
  store.save({ ...current(), status: "running" });
  store.save(
    append(current(), entry("review", "gate", "Continue?"), {
      status: "waiting",
    }),
  );
  const pending = current();
  const read = markVisit(pending, visit(pending), true);

  if (!read) throw Error("Expected an unread approval");
  store.save(read);
  expect(current().updated).toBe(pending.updated);
  expect(needsReview(current())).toBe(true);
  expect(unread(current())).toBe(false);
  store.save({ ...pending, title: "Renamed" });
  expect(current().attention?.read).toBe(true);
  store.save({ ...current(), status: "completed" });
  const result = current();
  expect(unread(result)).toBe(true);
  const viewed = markVisit(result, visit(result), true);

  if (!viewed) throw Error("Expected an unread completion");
  store.save(viewed);
  const manual = markVisit(current(), visit(current()), false);

  if (!manual) throw Error("Expected a manual unread change");
  store.save(manual);
  expect(markVisit(current(), visit(result), true)).toBeUndefined();
  const before = current();
  store.save({ ...current(), status: "running" });
  store.save({ ...current(), status: "completed" });
  expect(markVisit(current(), visit(before), true)).toBeUndefined();
  expect(unread(current())).toBe(true);
});

it("alerts once for each new approval and skips startup, cancellation and old approvals", () => {
  const { store, current } = fixture();
  const gate = notificationGate();
  const observe = () => gate.observe([current()], 0).ready.map((n) => n.kind);

  const ask = () =>
    store.save(
      append(current(), entry("check", "gate", "Confirm"), {
        status: "waiting",
      }),
    );

  ask();
  expect(observe()).toEqual([]);
  ask();
  expect(observe()).toEqual(["waiting"]);
  store.save(append(current(), entry("check", "log", "Pending")));
  expect(observe()).toEqual([]);
  store.save({ ...current(), status: "cancelled" });
  expect(observe()).toEqual([]);
  expect(needsReview(current())).toBe(false);
});

it("wakes quietly on timers and snoozed successes but announces a failure", () => {
  const { store, current } = fixture();
  const gate = notificationGate();
  const observe = () => gate.observe([current()], 0).ready.map((n) => n.kind);
  observe();
  store.save(snooze(current(), 500, 0, 100));
  store.save(onTimer(current(), defaultThreads, 500, false));
  expect(unread(current())).toBe(true);
  expect(observe()).toEqual([]);

  for (const status of ["completed", "failed"] as const) {
    store.save({ ...current(), status: "running" });
    store.save(snooze(current(), null, 0));
    store.save({ ...current(), status });
    expect(unread(current())).toBe(true);
    expect(observe()).toEqual(status === "failed" ? ["failed"] : []);
  }
});

it("defers PR watch completions, restarts the grace period after reconnect and drops superseded alerts", () => {
  const { store, current } = fixture();
  const gate = notificationGate();
  const observe = (now: number) => gate.observe([current()], now);

  const watch = () =>
    store.save(
      append(
        current(),
        { ...entry("", "request", "Check PR"), watchTurn: true },
        { status: "running" },
      ),
    );

  const finish = () => store.save({ ...current(), status: "completed" });
  observe(0);
  watch();
  finish();
  expect(observe(10)).toEqual({ ready: [], next: 5010 });
  gate.pause();
  expect(observe(8000)).toEqual({ ready: [], next: 13000 });
  watch();
  expect(observe(13001).ready).toEqual([]);
  finish();
  expect(observe(14000).next).toBe(19000);
  expect(observe(19000).ready).toEqual([
    { id: run.id, key: current().attention?.key, kind: "completed" },
  ]);
  expect(observe(19001).ready).toEqual([]);
});

it("keeps running threads in their projects when Working is hidden, preserving pins and group membership", () => {
  const running = { ...run, status: "running" as const };

  const pinned = {
    ...running,
    id: "pin",
    organization: { ...ungrouped, pinned: true },
  };

  const other = {
    ...run,
    id: "other",
    project: "two",
    organization: { ...ungrouped, group: "Release" },
  };

  const m = {
    ...initial,
    data: { ...initial.data, runs: [running, pinned, other] },
  };

  expect(groups(m).map((g) => g.title)).toEqual([
    "Pinned",
    "Active · Release",
    "Working",
  ]);
  expect(groups(m).flatMap((g) => g.visible)).toEqual([pinned, other]);
  expect(
    groups({ ...m, folded: { "shelf/Working": false } }).flatMap(
      (g) => g.visible,
    ),
  ).toEqual([pinned, other, running]);
  const noWorking = { ...m, layout: { working: false, projects: false } };
  expect(groups(noWorking).map((g) => g.title)).toEqual([
    "Pinned",
    "Active · Release",
    "Active",
  ]);
  const folders = groups({ ...m, layout: { working: true, projects: true } });
  expect(folders.map((g) => g.title)).toEqual([
    "Pinned",
    "Active · p",
    "Active · two",
  ]);
  expect(folders[2].group).toBe("");
  expect(folders[2].rows[0].organization?.group).toBe("Release");
});

it("keeps the selected settled item visible past the page boundary and exposes all rows for explicit group actions", () => {
  const runs = Array.from({ length: 25 }, (_, i) => ({
    ...run,
    id: "item-" + i,
    organization: { ...ungrouped, settled: true, group: "Example" },
  }));

  const m = { ...initial, thread: "item-24", data: { ...initial.data, runs } };
  const [heading] = groups(m);
  expect(heading.visible).toEqual([]);
  expect(heading.more).toEqual(0);
  expect(groups({ ...m, filter: "Settled" })[0].visible).toContain(runs[24]);
  const expanded = { ...m, folded: { "shelf/Settled": false } };

  const collapsed = {
    ...expanded,
    folded: { ...expanded.folded, [heading.key]: true },
  };

  expect(groups(collapsed)[0].visible).toEqual([runs[24]]);
  const [page] = groups(expanded);
  expect(page.rows).toHaveLength(25);
  expect(page.visible).toEqual([...runs.slice(0, 10), runs[24]]);
  expect(page.more).toEqual(14);
  const [full] = groups({ ...expanded, limits: { [heading.key]: 30 } });
  expect(full.visible).toEqual(runs);
  expect(full.more).toBe(0);
});

function placement(
  anchor: Run | null,
  after = false,
  heading = false,
  section: "Pinned" | "Active" = "Active",
) {
  return ops.Arrange.make({
    anchor: anchor && target(anchor),
    section,
    after,
    heading,
    into: anchor ? groupKey(anchor) : "",
  });
}

it("persists manual order independently of activity and returns finished work above it", () => {
  const { act, items, current, get, store, restart } = setupGroup();

  const ids = (runs: readonly Run[]) =>
    groups({ ...initial, data: { ...initial.data, runs } }).flatMap((g) =>
      g.rows.map((r) => r.id),
    );

  const old = placement(get("second"));
  act(placement(current()), ["third"]);
  expect(ids(items())).toEqual(["third", "test", "second"]);
  expect(() => act(old, ["test"])).toThrow(/destination/);

  const started = {
    ...get("second"),
    status: "running" as const,
    updated: 110,
  };

  store.save(started);
  store.save({ ...store.get("second"), status: "completed", updated: 140 });
  expect(ids(items())).toEqual(["second", "third", "test"]);
  expect(current().updated).toBe(run.updated);
  const reopened = restart();
  expect(ids(reopened.state().runs)).toEqual(["second", "third", "test"]);
});

it("keeps an ordered selection together across pin, wake, reopen and undo", () => {
  const { act, items, current, get, undo, store } = setupGroup();

  const pinned = () =>
    groups({ ...initial, data: { ...initial.data, runs: items() } })
      .find((g) => g.section === "Pinned")
      ?.rows.map((r) => r.id);

  act(ops.Snooze.make({ until: null }), ["third"]);
  act(ops.Settle.make({ settled: true }), ["second"]);
  act(placement(null, false, false, "Pinned"), ["test"]);

  const token = act(placement(current(), true, false, "Pinned"), [
    "third",
    "second",
  ]);

  expect(pinned()).toEqual(["test", "third", "second"]);
  expect(get("third").triage?.snooze).toBeNull();
  expect(get("second").organization?.settled).toBe(false);
  undo(token);
  expect(pinned()).toEqual(["test"]);
  expect(get("third").triage?.snooze?.until).toBeNull();
  expect(get("second").organization?.settled).toBe(true);

  const stale = act(placement(current(), false, false, "Pinned"), [
    "third",
    "second",
  ]);

  store.save({ ...get("second"), updated: 101 });
  expect(() => undo(stale)).toThrow(/changed/);
  expect(pinned()).toEqual(["third", "second", "test"]);
});

it("reorders headings independently of members and guards stale group drops", () => {
  const { act, items, current, get, undo } = setupGroup();

  const order = () =>
    groups({ ...initial, data: { ...initial.data, runs: items() } }).map((g) =>
      g.rows.map((r) => r.id),
    );

  act(joinRelease);
  act(ops.Move.make({ name: "Design" }), ["third"]);
  expect(() => act(placement(get("third"), true, true), ["test"])).toThrow(
    /changed/,
  );
  act(placement(current(), false, true), ["third"]);
  expect(order()).toEqual([["third"], ["test", "second"]]);
  act(placement(current()), ["second"]);
  expect(order()).toEqual([["third"], ["second", "test"]]);
  const out = act(placement(null), ["second"]);
  expect(groupKey(get("second"))).toBe("");
  undo(out);
  expect(order()).toEqual([["third"], ["second", "test"]]);
  act(placement(get("second"), true), ["third"]);
  expect(order()).toEqual([["second", "third", "test"]]);
});

it("keeps a watched row out of Active through final delivery, then restores it above the ordered rows", () => {
  const { act, items, current, store } = setupGroup();
  act(placement(current()), ["third"]);

  const watch = {
    ...ref,
    token: "test-watch",
    snapshot: null,
    checked: 1,
    errors: 0,
    commentTurns: 0,
    pending: [],
    stopped: "",
  };

  const visible = () =>
    groups({ ...initial, data: { ...initial.data, runs: items() } })
      .find((g) => g.section === "Active")
      ?.visible.map((r) => r.id);

  const position = current().sidebarPosition;
  expect(position?.rank).toBe(1);
  store.save({ ...current(), watches: [watch] });
  expect(visible()).toEqual(["third", "second"]);
  store.save({
    ...current(),
    watches: [{ ...watch, stopped: "Merged", pending: ["final"] }],
  });
  expect(current().sidebarPosition).toEqual(position);
  expect(visible()).toEqual(["third", "second"]);
  store.save({ ...current(), watches: [{ ...watch, stopped: "Merged" }] });
  expect(current().sidebarPosition).toBeNull();
  expect(visible()).toEqual(["test", "third", "second"]);
});

it.each(["failed", "interrupted"] as const)(
  "retains only inactive question labels for local draft recovery after %s",
  (status) => {
    const { store, current } = fixture({ ...run, status: "running" });

    const pending = {
      stageInput: "required" as const,
      key: "draft",
      index: 0,
      position: 0,
      blocking: false,
      items: [
        {
          header: "Tax",
          question: "Include tax?",
          custom: true,
          multiple: false,
          options: [],
        },
      ],
    };

    store.save({ ...current(), questions: [pending] });
    store.save({ ...current(), status });
    expect(current().questions).toEqual([]);
    expect(current().interruptedQuestions).toEqual([pending]);
    store.save({ ...current(), status: "running" });
    expect(current().interruptedQuestions).toBeUndefined();
  },
);

it("alerts once for an open question, wakes the thread and keeps it in the inbox until resolved", () => {
  const { store, current } = fixture({ ...run, status: "running" });
  const gate = notificationGate();
  const observe = () => gate.observe([current()], 0).ready.map((n) => n.kind);
  observe();
  store.save(snooze(current(), null, 0, 100));
  store.save(
    append(current(), entry("", "log", "Question"), {
      questions: [
        {
          key: "pending",
          index: 0,
          position: 0,
          blocking: false,
          items: [
            {
              header: "",
              question: "Pick?",
              custom: true,
              multiple: false,
              options: [],
            },
          ],
        },
      ],
    }),
  );
  expect(current().triage?.snooze).toBeNull();
  expect(observe()).toEqual(["question"]);
  expect(needsReview(current())).toBe(true);
  store.save({ ...current(), status: "completed" });
  expect(observe()).toEqual([]);
  store.save(markVisit(current(), visit(current()), true)!);
  expect(needsReview(current())).toBe(true);
  store.save({ ...current(), questions: [] });
  expect(observe()).toEqual([]);
  expect(needsReview(current())).toBe(false);
});
