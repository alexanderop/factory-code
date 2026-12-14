import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { Schema } from "effect";
import { Evaluation, pending } from "../../shared/evaluations.ts";

export function evaluationStore(home: string) {
  const db = new DatabaseSync(join(home, "evaluations.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS evaluations(id TEXT PRIMARY KEY, project TEXT, created INTEGER, active INTEGER, data TEXT)",
  );

  const write = db.prepare(
    "INSERT OR REPLACE INTO evaluations VALUES (?,?,?,?,?)",
  );

  const read = db.prepare(
    "SELECT data FROM evaluations WHERE project=? ORDER BY created DESC LIMIT 25",
  );

  const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Evaluation));

  function save(record: Evaluation) {
    write.run(
      record.id,
      record.project,
      record.created,
      Number(record.trials.some(pending)),
      JSON.stringify(record),
    );
  }

  for (const row of db
    .prepare("SELECT data FROM evaluations WHERE active=1")
    .all()) {
    const r = decode(row.data);
    save({
      ...r,
      trials: r.trials.map((t) =>
        pending(t)
          ? {
              ...t,
              status: t.status === "Scoring" ? "Unscored" : "Error",
              reason:
                "Interrupted by restart. Review the trial before retrying.",
            }
          : t,
      ),
    });
  }

  return {
    save,
    list: (project: string) => read.all(project).map((row) => decode(row.data)),
    close: () => db.close(),
  };
}
