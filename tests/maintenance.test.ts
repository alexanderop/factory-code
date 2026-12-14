import { it, expect } from "@effect/vitest";
import { Clock, Effect } from "effect";
import { TestClock } from "effect/testing";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Action, Run, scratchId } from "../shared/contracts.ts";
import { defaults } from "../shared/daily.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample } from "./example.ts";
import { inspect } from "../server/adapters/workspace.ts";
import { dailyService } from "../server/features/runs/daily.ts";
import { sidebarService } from "../server/features/runs/sidebar.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { localAdapters } from "../server/engine.ts";

const thread = Run.make({
  id: "one",
  project: scratchId,
  title: "Task",
  folder: true,
  provider: "codex",
  model: "",
  branch: "",
  cwd: "scratch",
  base: "",
  status: "completed",
  stage: "",
  diff: "",
  created: 1,
  updated: 1,
  archived: false,
  factory: chatFactory("codex"),
  entries: [],
});

const database = Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(
    Effect.sync(() => mkdtempSync(join(tmpdir(), "factory-maintenance-"))),
    (dir) => Effect.sync(() => rmSync(dir, { recursive: true, force: true })),
  );

  const store = yield* Effect.acquireRelease(
    Effect.sync(() => openStore(home, ["codex"])),
    (db) => Effect.sync(() => db.close()),
  );

  return { store, files: localAdapters(store.home, new Map()).files };
});

it.effect(
  "starts scratch retention at archive, resets it after restoring and honors undo",
  () =>
    Effect.gen(function* () {
      const { store, files } = yield* database;
      store.setDaily({ ...defaults, scratchDays: 7 });
      store.save(thread);
      const deleted: string[] = [];

      const service = dailyService(
        store,
        files,
        (a) => {
          if (Action.guards.DeleteScratch(a)) deleted.push(a.id);

          return "";
        },
        new Set(),
      );

      yield* TestClock.adjust("10 days");
      let now = yield* Clock.currentTimeMillis;
      const sidebar = sidebarService(store, () => now);

      const archive = () =>
        sidebar(Action.cases.Archive.make({ id: thread.id, value: true }));

      const { receipt } = archive();
      service.tick(() => false, now + 1);
      expect(deleted).toEqual([]);
      sidebar(Action.cases.UndoSidebar.make({ tokens: [receipt!.token] }));
      expect(store.get(thread.id).archived).toBe(false);
      archive();
      yield* TestClock.adjust("6 days");
      now = yield* Clock.currentTimeMillis;
      sidebar(Action.cases.Archive.make({ id: thread.id, value: false }));
      archive();
      yield* TestClock.adjust("7 days");
      const deadline = yield* Clock.currentTimeMillis;
      service.tick(() => false, deadline - 1);
      expect(deleted).toEqual([]);
      service.tick(() => false, deadline);
      expect(deleted).toEqual([thread.id]);
    }),
);

it.effect(
  "keeps an active automation exclusive after 30 skips and service recreation",
  () =>
    Effect.gen(function* () {
      const { store, files } = yield* database;
      const p = inspect("p", initExample(store.home));
      store.put(p);
      store.setDaily({
        ...defaults,
        jobs: [
          {
            id: "job",
            enabled: true,
            next: 0,
            minutes: 1,
            history: [],
            project: p.id,
            revision: p.revision,
            name: "Job",
            prompt: "Test",
            provider: "codex",
            model: "",
          },
        ],
      });
      const launched: string[] = [];

      const make = () =>
        dailyService(
          store,
          files,
          () => {
            const id = crypto.randomUUID();
            store.save({ ...thread, project: p.id, id, status: "waiting" });
            launched.push(id);

            return id;
          },
          new Set(),
        );

      const initial = make();

      for (let n = 0; n < 31; n++) {
        initial.tick(() => false, yield* Clock.currentTimeMillis);
        yield* TestClock.adjust("1 minute");
      }

      expect(store.state().daily?.jobs[0].history).toHaveLength(30);
      const restarted = make();
      restarted.tick(() => false, yield* Clock.currentTimeMillis);
      expect(launched).toHaveLength(1);
      store.save({ ...store.get(launched[0]), status: "completed" });
      yield* TestClock.adjust("1 minute");
      restarted.tick(() => false, yield* Clock.currentTimeMillis);
      expect(launched).toHaveLength(2);
      expect(restarted.deliver("job", "delivery")).toBe(false);
      store.save({ ...store.get(launched[1]), status: "completed" });
      expect(restarted.deliver("job", "delivery")).toBe(true);
      expect(make().deliver("job", "delivery")).toBe(true);
      expect(make().deliver("missing", "new")).toBe(false);
      expect(launched).toHaveLength(3);
    }),
);
