import { Schema as S } from "effect";
import {
  pageSize,
  groupSize,
  tableLimit,
  filterLimit,
  textLimit,
} from "./limits.ts";

const name = S.String.check(S.isMaxLength(1024));
const natural = S.Int.check(S.isGreaterThanOrEqualTo(0));

export const Query = S.Struct({
  table: natural,
  page: natural,
  group: natural,
  filter: S.String.check(S.isMaxLength(filterLimit)),
  sort: S.Int,
  descending: S.Boolean,
});

export type Query = typeof Query.Type;

export const first = Query.make({
  table: 0,
  page: 0,
  group: 0,
  filter: "",
  sort: -1,
  descending: false,
});

export const Table = S.Struct({ name, count: natural });

export type Table = typeof Table.Type;

const Column = S.Struct({
  name,
  type: S.String,
  generated: S.Boolean,
  primary: S.Boolean,
});

export type Column = typeof Column.Type;

// Numbers represent omitted BLOB lengths. SQLite returns all numeric values
// as strings so 64-bit integers never pass through a JavaScript number.
const Cell = S.Union([
  S.Null,
  natural,
  S.String.check(S.isMaxLength(2 * (textLimit + 1))),
]);

export type Cell = typeof Cell.Type;

export const Grid = S.Struct({
  count: natural,
  totalColumns: natural,
  columns: S.Array(Column).check(S.isMaxLength(groupSize)),
  rows: S.Array(S.Array(Cell).check(S.isMaxLength(groupSize))).check(
    S.isMaxLength(pageSize),
  ),
});

export type Grid = typeof Grid.Type;

export const Catalog = S.Struct({
  tables: S.Array(Table).check(S.isMaxLength(tableLimit)),
  wal: S.Boolean,
  size: natural,
});

export type Catalog = typeof Catalog.Type;

export type Request = { id: number; query: Query; file?: Blob };

export const Reply = S.Union([
  S.Struct({ id: natural, error: S.String }),
  S.Struct({
    id: natural,
    catalog: Catalog,
    grid: S.NullOr(Grid),
    problem: S.String,
  }),
]);

export type Reply = typeof Reply.Type;
