import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import {
  Environment,
  Preferences,
  Project,
  Run,
  type State,
} from "../src/contracts.ts";
import { effective, readDefaults } from "./defaults.ts";
import { starter } from "./studio.ts";
import { available } from "./workspace.ts";

// Keep existing worktrees at their original absolute paths.
export function defaultHome(userHome: string) {
  const current = join(userHome, ".factory-code");
  const legacy = join(userHome, ".foundry-local");
  return !existsSync(join(current, "factory-code.sqlite")) &&
    existsSync(join(legacy, "foundry.sqlite"))
    ? legacy
    : current;
}

function installed() {
  return [
    ...(available("codex") ? ["codex"] : []),
    ...(available("claude") ? ["claude-code"] : []),
  ];
}
export function openStore(home: string, providers = installed()) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  // One server may advance runs in a data directory. SQLite releases the
  // lease even if the server is terminated without a graceful shutdown.
  const lease = new DatabaseSync(join(home, "engine.lock.sqlite"));
  try {
    lease.exec("BEGIN EXCLUSIVE");
  } catch {
    lease.close();
    throw Error("Another Factory Code server is already using " + home);
  }
  const current = join(home, "factory-code.sqlite");
  const legacy = join(home, "foundry.sqlite");
  const database =
    !existsSync(current) && existsSync(legacy) ? legacy : current;
  const db = new DatabaseSync(database);
  db.exec(`PRAGMA journal_mode=WAL;
 PRAGMA foreign_keys=ON;
 PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, path TEXT UNIQUE, doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, updated INTEGER, doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, position INTEGER, doc TEXT NOT NULL, UNIQUE(run,position));
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, doc TEXT NOT NULL);
 PRAGMA user_version=2;`);
  const decodeProject = Schema.decodeUnknownSync(Project),
    decodeRun = Schema.decodeUnknownSync(Run);

  const subscribers = new Set<() => void>();
  let cached: State | undefined;
  let projects: State["projects"] | undefined;
  const row = db.prepare("SELECT doc FROM settings WHERE key='defaults'").get();
  const connections = db
    .prepare("SELECT doc FROM settings WHERE key='environments'")
    .get();
  let environments = connections
    ? Schema.decodeUnknownSync(Schema.Array(Environment))(
        JSON.parse(String(connections.doc)),
      )
    : [];
  function setEnvironments(next: readonly Environment[]) {
    db.prepare("INSERT OR REPLACE INTO settings VALUES ('environments',?)").run(
      JSON.stringify(next),
    );
    environments = next;
    changed();
  }
  let prefs: Preferences = row
    ? Schema.decodeUnknownSync(Preferences)(JSON.parse(String(row.doc)))
    : { mode: "off", enabled: false };
  const currentDefaults = () => readDefaults(home, prefs);
  let defaults = currentDefaults();
  function reloadDefaults(next?: Preferences) {
    if (next) {
      db.prepare("INSERT OR REPLACE INTO settings VALUES ('defaults',?)").run(
        JSON.stringify(next),
      );
      prefs = next;
    }
    defaults = currentDefaults();
    projects = undefined;
    changed();
  }
  const changed = () => {
    cached = undefined;
    subscribers.forEach((cb) => cb());
  };
  const hydrate = (row: Record<string, unknown>) =>
    decodeRun({
      ...JSON.parse(String(row.doc)),
      entries: db
        .prepare("SELECT doc FROM events WHERE run=? ORDER BY position")
        .all(String(row.id))
        .map((e) => JSON.parse(String(e.doc))),
    });
  function state(): State {
    return (cached ??= {
      starter,
      database,
      environments,
      providers,
      defaults,
      projects: (projects ??= db
        .prepare("SELECT doc FROM projects ORDER BY rowid")
        .all()
        .map(
          (row) =>
            effective(decodeProject(JSON.parse(String(row.doc))), defaults)
              .project,
        )),
      runs: db
        .prepare("SELECT id,doc FROM runs ORDER BY updated DESC")
        .all()
        .map(hydrate),
    });
  }
  function get(id: string) {
    const row = db.prepare("SELECT id,doc FROM runs WHERE id=?").get(id);
    if (!row) throw Error("Unknown thread.");
    return hydrate(row);
  }
  function save(run: Run) {
    const { entries, ...doc } = run;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "INSERT INTO runs VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,doc=excluded.doc",
      ).run(run.id, run.project, run.updated, JSON.stringify(doc));
      const count = Number(
        db.prepare("SELECT COUNT(*) AS n FROM events WHERE run=?").get(run.id)
          ?.n,
      );
      const append = db.prepare(
        "INSERT INTO events(run,position,doc) VALUES (?,?,?)",
      );
      for (let i = count; i < entries.length; i++)
        append.run(run.id, i, JSON.stringify(entries[i]));
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    changed();
  }
  function put(project: Project) {
    db.prepare(
      "INSERT INTO projects VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc",
    ).run(project.id, project.path, JSON.stringify(project));
    reloadDefaults();
  }
  function remove(id: string) {
    db.prepare("DELETE FROM projects WHERE id=?").run(id);
    projects = undefined;
    setEnvironments(
      environments.map((env) => {
        const projects = { ...env.projects },
          capabilities = { ...env.capabilities };
        delete capabilities[id];
        delete projects[id];
        return { ...env, projects, capabilities };
      }),
    );
  }
  return {
    home,
    currentDefaults,
    reloadDefaults,
    setEnvironments,
    state,
    get,
    save,
    put,
    remove,
    subscribers,
    close: () => {
      db.close();
      lease.close();
    },
  };
}
export type Store = ReturnType<typeof openStore>;
