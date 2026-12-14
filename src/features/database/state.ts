import { UiSchema } from "@effect/ui";
import { Schema as S, Predicate } from "effect";
import { Props } from "../viewer/binary.ts";
import { delimited } from "../viewer/delimited.ts";
import { Catalog, Query, Grid, first, type Cell } from "./protocol.ts";
import { pageSize, groupSize, textLimit } from "./limits.ts";

const output = S.Literals(["copy", "csv", "download"]);

const Control = S.Struct({
  id: S.Int,
  kind: S.Union([output, S.Literals(["load", "filter", "select"])]),
  query: Query,
});

export const Args = S.Struct({ ...Props.fields, control: Control });

export type Args = typeof Args.Type;

export const Model = S.Struct({
  attempt: S.Int,
  picking: S.Boolean,
  shown: Query,
  control: Control,
  catalog: S.NullOr(Catalog),
  grid: S.NullOr(Grid),
  busy: S.Boolean,
  problem: S.String,
  notice: S.String,
});

export type Model = typeof Model.Type;

export const initial = Model.make({
  attempt: 0,
  picking: false,
  shown: first,
  control: { id: 0, kind: "load", query: first },
  catalog: null,
  grid: null,
  busy: true,
  problem: "",
  notice: "",
});

export const Events = UiSchema.TaggedEnum({
  Ready: {
    id: S.Int,
    catalog: Catalog,
    grid: S.NullOr(Grid),
    problem: S.String,
  },
  Failed: { problem: S.String },
  Notice: { id: S.Int, message: S.String },
  Picker: { open: S.Boolean },
  Table: { table: S.Int },
  Page: { page: S.Int },
  Group: { group: S.Int },
  Sort: { column: S.Int },
  Filter: { filter: S.String },
  Export: { kind: output },
  Reload: {},
});

export type Events = typeof Events.Type;

export function update(m: Model, event: Events): Model {
  const { query, id } = m.control;

  const load = (
    patch: Partial<Query>,
    kind: "load" | "filter" | "select" = "load",
  ): Model => ({
    ...m,
    busy: true,
    problem: "",
    notice: "",
    control: { id: id + 1, kind, query: { ...query, page: 0, ...patch } },
  });

  return Events.match(event, {
    Ready: ({ id: request, catalog, grid, problem }) =>
      request === id
        ? { ...m, catalog, grid, problem, shown: query, busy: false }
        : m,
    Failed: ({ problem }) => ({
      ...m,
      problem,
      busy: false,
      catalog: null,
      grid: null,
    }),
    Notice: ({ id: request, message }) =>
      request === id ? { ...m, notice: message } : m,
    Picker: ({ open }) => ({ ...m, picking: open }),
    Table: ({ table }) =>
      m.catalog?.tables[table]
        ? { ...load({ ...first, table }, "select"), picking: false }
        : m,
    Page: ({ page }) =>
      m.busy || !m.grid || page < 0 || page * pageSize >= m.grid.count
        ? m
        : load({ page }),
    Group: ({ group }) =>
      m.busy || !m.grid || group < 0 || group * groupSize >= m.grid.totalColumns
        ? m
        : load({ group, sort: -1, descending: false }),
    Sort: ({ column }) => {
      if (m.busy || !m.grid?.columns[column]) return m;
      const same = query.sort === column;

      return load({
        sort: same && query.descending ? -1 : column,
        descending: same && !query.descending,
      });
    },
    Filter: ({ filter }) => load({ filter }, "filter"),
    Export: ({ kind }) =>
      m.busy
        ? m
        : { ...m, notice: "", control: { ...m.control, id: id + 1, kind } },
    Reload: () => ({ ...initial, attempt: m.attempt + 1 }),
  });
}

export function display(cell: Cell) {
  if (cell === null) return "NULL";

  if (Predicate.isNumber(cell))
    return "[blob: " + cell + (cell === 1 ? " byte]" : " bytes]");

  if (cell.length <= textLimit) return cell;
  const chars = Array.from(cell);

  return chars.length > textLimit
    ? chars.slice(0, textLimit).join("") + "…"
    : cell;
}

export function exportPage(grid: Grid, separator: "," | "\t") {
  return delimited(
    [
      grid.columns.map((c) => c.name),
      ...grid.rows.map((row) => row.map(display)),
    ],
    separator,
  );
}
