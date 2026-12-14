import { afterAll, describe, expect, it } from "vitest";
import initSqlJs from "sql.js";
import { DatabaseSync } from "node:sqlite";
import {
  mkdtempSync,
  realpathSync,
  readFileSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDocument } from "../server/adapters/files.ts";
import { documentKind } from "../shared/documentKinds.ts";
import { inspect } from "../src/features/database/database.ts";
import { first } from "../src/features/database/protocol.ts";
import {
  initial,
  Events,
  update,
  exportPage,
  display,
} from "../src/features/database/state.ts";
import { inventory } from "./databaseFixture.ts";

const SQL = await initSqlJs();
const root = realpathSync(mkdtempSync(join(tmpdir(), "fc-db-")));
const bytes = inventory(join(root, "sample.sqlite"));
const db = inspect(SQL, bytes);

afterAll(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

function snapshot(sql: string) {
  const source = new SQL.Database();

  try {
    source.run(sql);

    return inspect(SQL, source.export());
  } finally {
    source.close();
  }
}

describe("SQLite previews", () => {
  it("counts ordinary tables and includes virtual and stored generated columns", () => {
    expect(db.catalog.tables).toEqual([
      { name: "orders", count: 106 },
      { name: 'quoted "fruit"', count: 1 },
      { name: "seasonal", count: 0 },
      { name: "wide", count: 1 },
    ]);
    const grid = db.read(first);
    expect(grid.columns.filter((c) => c.generated).map((c) => c.name)).toEqual([
      "total",
      "remaining",
    ]);
    expect(grid.columns[0].primary).toBe(true);
    expect(grid.rows).toHaveLength(50);
    expect(grid.rows[0]).toEqual(["1", "Gala apple", "1", "7", "7", "119"]);
    expect(db.read({ ...first, page: 2 }).rows).toHaveLength(6);
    expect(db.read({ ...first, table: 2 }).rows).toEqual([]);
    expect(db.read({ ...first, table: 3, group: 1 }).rows).toEqual([
      [null, null, "4253"],
    ]);
  });
  it("quotes schema names and distinguishes blobs, exact integers, nulls and text", () => {
    const page = db.read({ ...first, table: 1 });
    expect(page.columns[0].name).toBe('one "column"');
    expect(page.rows[0]).toEqual([
      "=1+1",
      "9223372036854775807",
      3,
      null,
      "NULL",
      "field, report",
    ]);
    expect(exportPage(page, ",")).toContain(
      `'=1+1,9223372036854775807,[blob: 3 bytes],NULL,NULL,"field, report"`,
    );
    expect(exportPage(page, "\t")).toContain("'=1+1\t9223372036854775807");
  });
  it("sorts numbers before converting and applies literal filters to every page", () => {
    expect(db.read({ ...first, sort: 2, descending: true }).rows[0][0]).toBe(
      "106",
    );
    expect(db.read({ ...first, filter: "CITRUS" }).rows).toEqual([
      ["104", "Summer citrus", "104", "7", "728", "16"],
    ]);
    expect(db.read({ ...first, filter: "%" }).count).toBe(0);
    expect(db.read({ ...first, filter: "' OR 1=1 --" }).count).toBe(0);
    expect(db.read({ ...first, table: 1, filter: "102030" }).count).toBe(0);
  });
  it("clips by code point and leaves large blobs in SQLite", () => {
    const value = "🍊".repeat(1024);

    const preview = snapshot(
      "CREATE TABLE sample(label,raw);INSERT INTO sample VALUES('" +
        value +
        "more',zeroblob(1000000));",
    );

    try {
      const [label, blob] = preview.read(first).rows[0];
      expect(display(label)).toBe(value + "…");
      expect(blob).toBe(1000000);
    } finally {
      preview.close();
    }
  });
  it("handles an empty schema and rejects oversized catalogs, invalid identifiers and pages", () => {
    const empty = snapshot("CREATE TABLE a(b);DROP TABLE a;");
    expect(empty.catalog.tables).toEqual([]);
    empty.close();
    expect(() =>
      snapshot(
        Array.from(
          { length: 101 },
          (_, i) => "CREATE TABLE t" + i + "(c);",
        ).join(""),
      ),
    ).toThrow("100 user tables");

    for (const patch of [
      { table: 4 },
      { page: 3 },
      { page: -1 },
      { group: 1 },
      { sort: 6 },
      { sort: -2 },
      { filter: "\0" },
      { filter: "a".repeat(201) },
    ])
      expect(() => db.read({ ...first, ...patch })).toThrow();
  });
  it("flags a real WAL snapshot and leaves the live database untouched", () => {
    const path = join(root, "live.db");
    const live = new DatabaseSync(path);

    try {
      live.exec(
        "PRAGMA journal_mode=WAL;CREATE TABLE test(id);INSERT INTO test VALUES(1);PRAGMA wal_checkpoint(TRUNCATE);INSERT INTO test VALUES(2)",
      );
      const file = readFileSync(path);
      const preview = inspect(SQL, file);

      try {
        expect(preview.catalog.wal).toBe(true);
        expect(preview.read(first).rows).toEqual([["1"]]);
        expect(live.prepare("SELECT id FROM test").all()).toHaveLength(2);
        expect(readFileSync(path)).toEqual(file);
      } finally {
        preview.close();
      }
    } finally {
      live.close();
    }
  });
  it("requires a matching header and confines file access to the workspace", async () => {
    writeFileSync(join(root, "fake.db"), "ordinary text");
    symlinkSync("sample.sqlite", join(root, "link.sqlite3"));
    expect(documentKind("DB.SQLITE3")).toBe("sqlite");
    expect(documentKind("live.db-wal")).toBeNull();
    expect(() => openDocument(root, "fake.db", true)).toThrow("SQLite");
    expect(() => openDocument(root, "link.sqlite3", true)).toThrow();
    expect(() => openDocument(root, "../sample.sqlite", true)).toThrow();
    const { stream } = openDocument(root, "sample.sqlite", true);
    const chunks: Buffer[] = [];

    for await (const chunk of stream) chunks.push(chunk);
    expect(Buffer.concat(chunks)).toEqual(bytes);
  });
  it("keeps the previous page label with its data and ignores stale replies", () => {
    const ready = Events.Ready({
      id: 0,
      catalog: db.catalog,
      grid: db.read(first),
      problem: "",
    });

    const shown = update(initial, ready);
    const pending = update(shown, Events.Page({ page: 1 }));
    expect(pending.shown.page).toBe(0);
    expect(pending.control.query.page).toBe(1);
    const filtered = update(pending, Events.Filter({ filter: "Gala" }));
    expect(filtered.control.query.page).toBe(0);
    expect(update(filtered, ready)).toBe(filtered);
    expect(update(filtered, Events.Export({ kind: "copy" }))).toBe(filtered);
  });
});
