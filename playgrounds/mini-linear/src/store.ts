import Dexie, { type EntityTable } from "dexie";
import type { Issue } from "./board";
import { seed } from "./seed";

const db = new Dexie("mini-linear-v1") as Dexie & {
  issues: EntityTable<Issue, "id">;
};
db.version(1).stores({ issues: "++id" });
db.on("populate", () => {
  void db.issues.bulkAdd(seed());
});
export const board = db.issues;
export function reset() {
  return db.transaction("rw", board, async () => {
    await board.clear();
    await board.bulkAdd(seed());
  });
}
export async function save(issue: Issue) {
  const { id, ...fields } = issue;
  const data = {
    ...fields,
    title: issue.title.trim(),
    comments: [...issue.comments],
  };
  if (!data.title) throw new Error("Enter an issue title.");
  if (id) {
    if (!(await board.update(id, data))) throw new Error("Issue no longer exists.");
  } else {
    await board.add(data);
  }
}
