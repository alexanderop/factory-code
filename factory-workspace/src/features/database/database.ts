import type { Database, SqlJsStatic, SqlValue } from "sql.js";
import { documentLimit, headerMatches } from "../../../shared/documentKinds.ts";
import {
  pageSize,
  groupSize,
  tableLimit,
  filterLimit,
  textLimit,
} from "./limits.ts";
import type { Query, Catalog, Column, Table, Grid, Cell } from "./protocol.ts";

export class PreviewError extends Error {}

// Identifiers come exclusively from SQLite's own schema. Qualify columns so
// a missing name cannot silently turn into a double-quoted string literal.
function quote(name: string) {
  if (!name || name.length > 1024 || name.includes("\0"))
    throw new PreviewError("Unsupported table or column name.");

  return '"' + name.replaceAll('"', '""') + '"';
}

function select(db: Database, query: string, parameters: SqlValue[] = []) {
  return db.exec(query, parameters)[0]?.values ?? [];
}

function count(db: Database, source: string, parameters: SqlValue[] = []) {
  const value = Number(
    select(db, "SELECT count(*) " + source, parameters)[0]?.[0],
  );

  if (!Number.isSafeInteger(value) || value < 0)
    throw new PreviewError("Could not count the rows.");

  return value;
}

function tablesOf(db: Database): Table[] {
  const tables: Table[] = [];

  for (const [schema, value, kind] of select(db, "PRAGMA main.table_list")) {
    const name = String(value);

    if (schema !== "main" || kind !== "table" || /^sqlite_/i.test(name))
      continue;

    if (tables.length >= tableLimit)
      throw new PreviewError(
        "Preview databases containing up to 100 user tables.",
      );
    tables.push({ name, count: count(db, "FROM main." + quote(name)) });
  }

  return tables.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
}

function columnsOf(db: Database, name: string) {
  const columns: Column[] = [];

  for (const [, value, type, , , pk, hidden] of select(
    db,
    "PRAGMA main.table_xinfo(" + quote(name) + ")",
  )) {
    if (hidden === 1) continue;
    columns.push({
      name: String(value),
      type: String(type ?? "").slice(0, 120),
      primary: Number(pk) > 0,
      generated: hidden === 2 || hidden === 3,
    });
  }

  return columns;
}

function cell(value: SqlValue): Cell {
  if (value instanceof Uint8Array)
    throw new PreviewError("Unexpected binary value.");

  return value;
}

function readPage(db: Database, catalog: Catalog, query: Query): Grid {
  const { table, page, group, sort, descending, filter } = query;
  const item = catalog.tables[table];

  if (
    !item ||
    ![table, page, group, sort].every(Number.isSafeInteger) ||
    page < 0 ||
    group < 0 ||
    filter.length > filterLimit ||
    filter.includes("\0")
  )
    throw new PreviewError("Invalid table selection.");
  const all = columnsOf(db, item.name);
  const columns = all.slice(group * groupSize, (group + 1) * groupSize);

  if (!columns.length || sort < -1 || sort >= columns.length)
    throw new PreviewError("Invalid column selection.");

  const names = columns.map((c) => "v." + quote(c.name));

  const fields = names.map(
    (n) =>
      `CASE WHEN typeof(${n})='blob' THEN length(${n}) ELSE substr(CAST(${n} AS TEXT),1,${textLimit + 1}) END`,
  );

  const needle = filter.trim();

  const where = needle
    ? " WHERE " +
      names
        .map(
          (n) =>
            `instr(lower(CASE WHEN typeof(${n})!='blob' THEN substr(CAST(${n} AS TEXT),1,${textLimit}) END),lower(?1))>0`,
        )
        .join(" OR ")
    : "";

  const source = "FROM main." + quote(item.name) + " AS v" + where;
  const params = needle ? [needle] : [];
  const total = needle ? count(db, source, params) : item.count;

  if (page > 0 && page * pageSize >= total)
    throw new PreviewError("Page outside this table.");

  const order =
    sort === -1
      ? ""
      : " ORDER BY " + names[sort] + (descending ? " DESC" : " ASC");

  const sql = `SELECT ${fields.join(",")} ${source}${order} LIMIT ${pageSize} OFFSET ${page * pageSize}`;

  const rows = select(db, sql, params).map((row) => row.map(cell));

  return { columns, count: total, totalColumns: all.length, rows };
}

export function inspect(SQL: SqlJsStatic, bytes: Uint8Array) {
  if (bytes.length > documentLimit || !headerMatches("sqlite", bytes))
    throw new PreviewError("This file is not a readable SQLite database.");
  const db = new SQL.Database(bytes);

  try {
    db.run(
      "PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA hard_heap_limit=134217728; PRAGMA query_only=ON;",
    );

    const catalog: Catalog = {
      tables: tablesOf(db),
      wal: bytes[18] === 2 || bytes[19] === 2,
      size: bytes.byteLength,
    };

    return {
      catalog,
      read: (query: Query) => readPage(db, catalog, query),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
