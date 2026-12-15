import { Task } from "../../shared/tasks.ts";
import { Book, DesignAction, emptyBook } from "../../shared/design.ts";
import { IssueSnapshot } from "../../shared/issues.ts";
import type { SnapshotWrite } from "../features/runs/linkedIssues.ts";
import { PermissionMode } from "../../shared/permissions.ts";
import { Catalog } from "../../shared/projectActions.ts";
import { scratchProject } from "./projects/scratch.ts";
import { section } from "../../shared/order.ts";
import { groupKey } from "../../shared/sidebar.ts";
import { Attention } from "../../shared/attention.ts";
import { Triage } from "../../shared/triage.ts";
import { trackActivity } from "../domain/attention.ts";
import { ThreadSettings, defaultThreads } from "../../shared/triage.ts";
import { wakeOnActivity } from "../domain/triage.ts";
import { ProjectProfile } from "../../shared/projectManagement.ts";
import { Daily, defaults as dailyDefaults } from "../../shared/daily.ts";
import { ModelSettings, emptyModels } from "../../shared/models.ts";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { checkpointDir } from "./checkpoints.ts";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import {
  Environment,
  Preferences,
  scratchId,
  Project,
  Run,
  type State,
} from "../../shared/contracts.ts";
import { effective, readDefaults } from "./projects/defaults.ts";
import { starter, pstack } from "./projects/studio.ts";

// Keep existing worktrees at their original absolute paths.
export function defaultHome(userHome: string) {
  const current = join(userHome, ".factory-code");
  const legacy = join(userHome, ".foundry-local");

  return !existsSync(join(current, "factory-code.sqlite")) &&
    existsSync(join(legacy, "foundry.sqlite"))
    ? legacy
    : current;
}

export function openStore(home: string, providers: readonly string[]) {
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
 CREATE TABLE IF NOT EXISTS project_profiles(project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS agent_tasks(id TEXT PRIMARY KEY, project TEXT REFERENCES projects(id) ON DELETE CASCADE, doc TEXT NOT NULL);
 UPDATE agent_tasks SET doc=json_set(doc,'$.status','interrupted','$.error','The workspace server restarted before this task finished.')
 WHERE json_extract(doc,'$.status')='running';
 CREATE TABLE IF NOT EXISTS design_books(project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, updated INTEGER, doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS issue_snapshots(run TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, url TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY(run,url));
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, position INTEGER, doc TEXT NOT NULL, UNIQUE(run,position));
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, doc TEXT NOT NULL);
 PRAGMA user_version=2;`);

  // Older versions reserved the ID "example" for an auto-created project.
  // Keep the original documents, events and files. Release the unique path
  // only for demo-only repositories so the folder can be added explicitly.
  db.exec(`UPDATE projects
    SET path = CASE WHEN EXISTS (
      SELECT 1 FROM runs WHERE project = 'example' AND json_extract(doc, '$.provider') <> 'example'
    ) THEN path ELSE NULL END,
    doc = json_set(doc, '$.example', json('false'))
    WHERE id = 'example' AND json_extract(doc, '$.example') = 1`);

  const visibleRuns = `SELECT id,doc FROM runs
    WHERE (project <> 'example' OR json_extract(doc, '$.provider') <> 'example')`;

  const decodeProfile = Schema.decodeSync(
    Schema.fromJsonString(ProjectProfile),
  );

  const decodeProject = Schema.decodeUnknownSync(Project),
    decodeRun = Schema.decodeUnknownSync(Run);

  const subscribers = new Set<() => void>();
  let cached: State | undefined;
  let projects: State["projects"] | undefined;
  const row = db.prepare("SELECT doc FROM settings WHERE key='defaults'").get();

  const dailyRow = db
    .prepare("SELECT doc FROM settings WHERE key='daily'")
    .get();

  let daily = dailyRow
    ? Schema.decodeSync(Schema.fromJsonString(Daily))(String(dailyRow.doc))
    : dailyDefaults;

  function setDaily(next: Daily) {
    db.prepare("INSERT OR REPLACE INTO settings VALUES ('daily',?)").run(
      JSON.stringify(next),
    );
    daily = next;
    changed();
  }

  const threads = db
    .prepare("SELECT doc FROM settings WHERE key='threads'")
    .get();

  let threadSettings = threads
    ? Schema.decodeSync(Schema.fromJsonString(ThreadSettings))(
        String(threads.doc),
      )
    : defaultThreads;

  function setThreadSettings(next: ThreadSettings) {
    db.prepare("INSERT OR REPLACE INTO settings VALUES ('threads',?)").run(
      JSON.stringify(next),
    );
    threadSettings = next;
    changed();
  }

  const actions = db
    .prepare("SELECT doc FROM settings WHERE key='actions'")
    .get();

  let scripts: Catalog = actions
    ? Schema.decodeSync(Schema.fromJsonString(Catalog))(String(actions.doc))
    : {};

  function setScripts(next: Catalog) {
    db.prepare("INSERT OR REPLACE INTO settings VALUES ('actions',?)").run(
      JSON.stringify(next),
    );
    scripts = next;
    changed();
  }

  const catalog = db
    .prepare("SELECT doc FROM settings WHERE key='models'")
    .get();

  let models = catalog
    ? Schema.decodeSync(Schema.fromJsonString(ModelSettings))(
        String(catalog.doc),
      )
    : emptyModels;

  function setModels(next: ModelSettings) {
    db.prepare("INSERT OR REPLACE INTO settings VALUES ('models',?)").run(
      JSON.stringify(next),
    );
    models = next;
    changed();
  }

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
    scratch = scratchProject(home, defaults);
    projects = undefined;
    changed();
  }

  const changed = () => {
    cached = undefined;
    subscribers.forEach((cb) => cb());
  };

  const hydrate = (row: Record<string, SQLOutputValue>) =>
    decodeRun({
      ...JSON.parse(String(row.doc)),
      entries: db
        .prepare("SELECT doc FROM events WHERE run=? ORDER BY position")
        .all(String(row.id))
        .map((e) => JSON.parse(String(e.doc))),
    });

  let scratch = scratchProject(home, defaults);
  // Scratch runs share a private foreign-key parent. It is never a selectable
  // repository, runner binding or provider of project-level instructions.
  db.prepare("INSERT OR IGNORE INTO projects VALUES(?,?,?)").run(
    scratchId,
    ":scratch:",
    JSON.stringify(scratch),
  );

  const managedModes = process.env.FACTORY_CODE_ALLOWED_PERMISSIONS?.split(
    ",",
  ).map((mode) => Schema.decodeUnknownSync(PermissionMode)(mode.trim()));

  const decodeTask = Schema.decodeUnknownSync(Schema.fromJsonString(Task));
  const encodeTask = Schema.encodeSync(Schema.fromJsonString(Task));

  function tasks() {
    return db
      .prepare("SELECT doc FROM agent_tasks ORDER BY rowid DESC")
      .all()
      .map((row) => decodeTask(row.doc));
  }

  function state(): State {
    return (cached ??= {
      tasks: tasks(),
      starter,
      pstack,
      scratch,
      scripts,
      models,
      threadSettings,
      daily,
      database,
      environments,
      providers,
      ...(managedModes ? { managedModes } : undefined),
      defaults,
      projects: (projects ??= db
        .prepare(
          "SELECT p.doc, f.doc AS profile FROM projects p LEFT JOIN project_profiles f ON f.project=p.id WHERE p.id<>? AND p.path IS NOT NULL ORDER BY p.rowid",
        )
        .all(scratchId)
        .map((row) => {
          const doc = decodeProject(JSON.parse(String(row.doc)));

          const profile = row.profile
            ? decodeProfile(String(row.profile))
            : undefined;

          const p = profile
            ? { ...doc, profile, name: profile.alias || doc.name }
            : doc;

          return effective(p, defaults).project;
        })),
      runs: db
        .prepare(visibleRuns + " ORDER BY updated DESC")
        .all()
        .map(hydrate),
    });
  }

  function get(id: string) {
    const row = db.prepare(visibleRuns + " AND id=?").get(id);

    if (!row) throw Error("Unknown thread.");

    return hydrate(row);
  }

  function issueSnapshot(id: string, url: string) {
    const row = db
      .prepare("SELECT doc FROM issue_snapshots WHERE run=? AND url=?")
      .get(id, url);

    return row
      ? Schema.decodeSync(Schema.fromJsonString(IssueSnapshot))(String(row.doc))
      : null;
  }

  function save(run: Run, issue?: SnapshotWrite) {
    saveAll([run], undefined, undefined, issue);
  }

  const prior = db.prepare(
    `SELECT json_extract(doc,'$.status') AS status,
            json_extract(doc,'$.attention') AS attention,
            json_extract(doc,'$.triage') AS triage,
            EXISTS(SELECT 1 FROM json_each(doc,'$.watches')
                   WHERE json_extract(value,'$.stopped') = ''
                      OR json_array_length(value,'$.pending')>0) AS watched,
            (SELECT COUNT(*) FROM events WHERE run=runs.id) AS n
       FROM runs WHERE id=?`,
  );

  const phase = Schema.decodeUnknownSync(Run.fields.status);
  const attention = Schema.decodeSync(Schema.fromJsonString(Attention));
  const triage = Schema.decodeSync(Schema.fromJsonString(Triage));

  function saveAll(
    runs: readonly Run[],
    project?: Project,
    rewind?: Run,
    issue?: SnapshotWrite,
  ) {
    if (!runs.length && !project) return;
    db.exec("BEGIN IMMEDIATE");

    try {
      if (rewind) {
        const [next] = runs;

        if (
          next.id !== rewind.id ||
          JSON.stringify(get(next.id)) !== JSON.stringify(rewind)
        )
          throw Error("Thread changed. Review the message again.");
        db.prepare("DELETE FROM events WHERE run=? AND position>=?").run(
          next.id,
          next.entries.length,
        );
      }

      if (project) writeProject(project);

      const upsert = db.prepare(
        "INSERT INTO runs VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET project=excluded.project,updated=excluded.updated,doc=excluded.doc",
      );

      const append = db.prepare(
        "INSERT INTO events(run,position,doc) VALUES (?,?,?)",
      );

      for (const run of runs) {
        const row = prior.get(run.id);
        const count = Number(row?.n ?? 0);

        const prev = row
          ? {
              status: phase(row.status),
              attention: row.attention
                ? attention(String(row.attention))
                : undefined,
              triage: row.triage ? triage(String(row.triage)) : undefined,
            }
          : undefined;

        const { entries, ...doc } = trackActivity(
          wakeOnActivity(run),
          prev,
          count,
        );

        // Returning from Working goes above the manually ordered active peers.
        const returned =
          run.sidebarPosition?.section === "Active" &&
          !groupKey(run) &&
          (prev?.status === "running" ||
            (row?.watched && prev?.status !== "waiting")) &&
          section(run) === "Active";

        upsert.run(
          run.id,
          run.project,
          run.updated,
          JSON.stringify(returned ? { ...doc, sidebarPosition: null } : doc),
        );

        if (issue)
          db.prepare(
            "INSERT OR REPLACE INTO issue_snapshots VALUES (?,?,?)",
          ).run(run.id, issue.url, JSON.stringify(issue.snapshot));

        if (run.issueLinks?.dismissed.length)
          db.prepare(
            "DELETE FROM issue_snapshots WHERE run=? AND url IN (SELECT value FROM json_each(?))",
          ).run(run.id, JSON.stringify(run.issueLinks.dismissed));

        for (let i = count; i < entries.length; i++)
          append.run(run.id, i, JSON.stringify(entries[i]));
      }

      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }

    if (project) projects = undefined;
    changed();
  }

  function writeProject(project: Project, trustRunner?: boolean) {
    // Inspection replaces the project document. Only an explicit user action
    // can grant trust, and a stale project snapshot cannot undo revocation.
    const scope = project.factory?.runnerScope;

    const enabled =
      scope &&
      (trustRunner ??
        !!db
          .prepare(
            "SELECT 1 FROM projects WHERE id=? AND path=? AND json_extract(doc, '$.trustedRunner')=?",
          )
          .get(project.id, project.path, scope));

    const doc = { ...project, trustedRunner: enabled ? scope : undefined };

    db.prepare(
      "INSERT INTO projects VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET path=excluded.path,doc=excluded.doc",
    ).run(project.id, project.path, JSON.stringify(doc));
  }

  function put(project: Project, trustRunner?: boolean) {
    writeProject(project, trustRunner);
    reloadDefaults();
  }

  // A fork can retain an earlier checkpoint after either thread moves.
  function releasedFolders(removing: (r: Run) => boolean) {
    const retained = new Set<string>();
    const removed = new Set<string>();

    for (const run of state().runs) {
      if (run.cloud || run.remote) continue;
      const owners = removing(run) ? removed : retained;

      for (const point of run.checkpoints ?? [])
        owners.add(point.owner ?? run.id);
    }

    return Array.from(removed)
      .filter((id) => !retained.has(id))
      .map((id) => checkpointDir(home, id));
  }

  function remove(id: string) {
    const folders = releasedFolders((r) => r.project === id);

    db.prepare("DELETE FROM projects WHERE id=?").run(id);

    projects = undefined;

    const settings = { ...daily.projects };
    delete settings[id];
    setDaily({
      ...daily,
      revision: daily.revision + 1,
      projects: settings,
      jobs: daily.jobs.filter((job) => job.project !== id),
      ...(daily.collections && {
        collections: daily.collections.map((c) => ({
          ...c,
          projects: c.projects.filter((key) => key !== id),
        })),
      }),
      ...(daily.browser && {
        browser: Object.fromEntries(
          Object.entries(daily.browser).filter(
            ([key]) => !key.startsWith("[" + JSON.stringify(id) + ","),
          ),
        ),
      }),
    });

    if (prefs.factories?.[id]) {
      const factories = { ...prefs.factories };
      delete factories[id];
      reloadDefaults({ ...prefs, factories });
    }

    if (threadSettings.permissions?.projects[id]) {
      const overrides = { ...threadSettings.permissions.projects };
      delete overrides[id];
      setThreadSettings({
        ...threadSettings,
        revision: threadSettings.revision + 1,
        permissions: { ...threadSettings.permissions, projects: overrides },
      });
    }

    if (scripts[id]) {
      const next = { ...scripts };
      delete next[id];
      setScripts(next);
    }

    if (models.defaults.some((d) => d.project === id))
      setModels({
        ...models,
        revision: models.revision + 1,
        defaults: models.defaults.filter((d) => d.project !== id),
      });
    setEnvironments(
      environments.map((env) => {
        const projects = { ...env.projects },
          capabilities = { ...env.capabilities };

        delete capabilities[id];
        delete projects[id];

        return { ...env, projects, capabilities };
      }),
    );

    for (const folder of folders)
      rmSync(folder, { recursive: true, force: true });
  }

  return {
    home,
    setProjectProfile(id: string, profile: ProjectProfile) {
      db.prepare("INSERT OR REPLACE INTO project_profiles VALUES(?,?)").run(
        id,
        JSON.stringify(profile),
      );
      projects = undefined;
      changed();
    },
    saveTask(task: Task) {
      // Late results must not resurrect removed projects.
      const saved = db
        .prepare(
          `INSERT INTO agent_tasks
        SELECT ?,id,? FROM projects WHERE id=?
        ON CONFLICT(id) DO UPDATE SET doc=excluded.doc WHERE doc<>excluded.doc`,
        )
        .run(task.id, encodeTask(task), task.project);

      if (!saved.changes) return;

      // Reviews and research replace a single project catalog. Only the current
      // result is addressable. Prototype tasks point at independent versions.
      if (
        Task.guards.Design(task) &&
        task.status === "completed" &&
        !DesignAction.guards.Create(task.action)
      )
        db.prepare(
          `DELETE FROM agent_tasks WHERE project=? AND id<>?
          AND json_extract(doc,'$.status')='completed'
          AND json_extract(doc,'$.action._tag') IN ('Research','Review')`,
        ).run(task.project, task.id);

      if (Task.guards.Evaluation(task) && task.done === 0)
        db.prepare(
          `DELETE FROM agent_tasks WHERE id IN (SELECT id FROM agent_tasks
          WHERE project=? AND json_extract(doc,'$._tag')='Evaluation' ORDER BY rowid DESC LIMIT -1 OFFSET 25)`,
        ).run(task.project);
      changed();
    },
    dismissTask(id: string) {
      const result = db
        .prepare(
          "DELETE FROM agent_tasks WHERE id=? AND json_extract(doc,'$.status')<>'running'",
        )
        .run(id);

      if (result.changes) changed();
    },
    designBook(project: string) {
      const row = db
        .prepare("SELECT doc FROM design_books WHERE project=?")
        .get(project);

      return row
        ? Schema.decodeSync(Schema.fromJsonString(Book))(String(row.doc))
        : emptyBook;
    },
    saveDesign(project: string, book: Book) {
      const doc = Schema.encodeSync(Schema.fromJsonString(Book))(book);

      if (Buffer.byteLength(doc) > 6 * 1024 * 1024)
        throw Error(
          "Design storage is full for this project. Remove an unused version first.",
        );
      db.prepare(
        "INSERT INTO design_books VALUES(?,?) ON CONFLICT(project) DO UPDATE SET doc=excluded.doc",
      ).run(project, doc);
    },
    currentDefaults,
    reloadDefaults,
    setEnvironments,
    setModels,
    setScripts,
    setThreadSettings,
    setDaily,
    state,
    get,
    save,
    issueSnapshot,
    saveAll,
    rewind: (before: Run, after: Run) => saveAll([after], undefined, before),
    put,
    remove,
    deleteSide(id: string) {
      const folders = releasedFolders((r) => r.id === id);

      const result = db
        .prepare(
          "DELETE FROM runs WHERE id=? AND json_extract(doc,'$.sideChat.parent') IS NOT NULL",
        )
        .run(id);

      if (!result.changes) throw Error("Choose a side chat.");
      changed();

      for (const folder of folders)
        rmSync(folder, { recursive: true, force: true });
    },
    deleteScratch(id: string) {
      const folders = releasedFolders(
        (r) => r.id === id || r.sideChat?.parent === id,
      );

      const result = db
        .prepare(
          "DELETE FROM runs WHERE (id=? OR json_extract(doc,'$.sideChat.parent')=?) AND project=? AND json_extract(doc,'$.archived')=1",
        )
        .run(id, id, scratchId);

      if (!result.changes) throw Error("Choose an archived scratch thread.");
      changed();

      for (const folder of folders)
        rmSync(folder, { recursive: true, force: true });
    },
    subscribe(listener: () => void) {
      subscribers.add(listener);

      return () => {
        subscribers.delete(listener);
      };
    },
    close: () => {
      db.close();
      lease.close();
    },
  };
}
