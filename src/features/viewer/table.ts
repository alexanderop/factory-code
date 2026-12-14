import type { Viewer } from "./state.ts";

export interface Grid {
  headings: string[];
  rows: string[][];
}

export function readTable(text: string, separator: "," | "\t"): Grid | string {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  let width = 0;
  let cells = 0;
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

  for (let i = 0; i <= source.length; i++) {
    const ch = source[i];

    if (quoted) {
      if (ch === undefined) return "Unclosed quoted field.";

      if (ch !== '"') cell += ch;
      else if (source[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === separator || ch === "\n" || ch === undefined) {
      if (ch === undefined && !row.length && !closed && !cell) break;

      if (row.length >= 512 || ++cells > 100000 || rows.length >= 20001)
        return "Table exceeds the preview limit.";
      row.push(cell);
      cell = "";
      closed = false;

      if (ch !== separator) {
        width = Math.max(width, row.length);
        rows.push(row);
        row = [];
      }
    } else if (closed) {
      if (ch !== " " && ch !== "\t")
        return "Unexpected text after a quoted field.";
    } else if (ch === '"' && !cell) quoted = true;
    else cell += ch;
  }

  const headings = rows.shift();

  if (!headings) return "Empty table.";

  while (headings.length < width) headings.push("");

  return { headings, rows };
}

const compare = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function compareCells(a: string, b: string) {
  const decimal = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  if (decimal.test(a) && decimal.test(b)) return Number(a) - Number(b);

  return compare.compare(a, b);
}

export function pageOf(grid: Grid, state: Viewer) {
  const { filter, sort, descending } = state;
  const term = filter.trim().toLowerCase();

  const matches = term
    ? grid.rows.filter((row) =>
        row.some((value) => value.toLowerCase().includes(term)),
      )
    : grid.rows;

  const ordered =
    sort < 0
      ? matches
      : matches.toSorted(
          (a, b) =>
            (descending ? -1 : 1) * compareCells(a[sort] ?? "", b[sort] ?? ""),
        );

  // Bound mounted cells even when a file contains hundreds of columns.
  const limit = Math.min(100, Math.floor(2400 / grid.headings.length));
  const size = ordered.length;
  const last = Math.max(0, Math.ceil(size / limit) - 1);
  const page = Math.min(state.page, last);
  const start = page * limit;

  return { size, page, last, start, rows: ordered.slice(start, start + limit) };
}
