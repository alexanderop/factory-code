import { Schema as S } from "effect";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Source } from "../../domain/handoff.ts";

const indexSchema = S.Array(
  S.Struct({
    id: S.String,
    title: S.String,
    length: S.Int,
    starts: S.Array(S.Int),
    offsets: S.Array(S.Int),
  }),
);

function boundary(text: string, end: number) {
  const next = text.charCodeAt(end);

  return next >= 0xdc00 && next <= 0xdfff ? end - 1 : end;
}

// The index and chunks live only in this invocation's private MCP directory.
// A tool call never supplies a path. Page through long histories without
// loading the entire conversation into the extra server process.
export function saveSources(dir: string, threads: readonly Source[]) {
  const index = threads.map((row, source) => {
    const starts: number[] = [],
      offsets: number[] = [];

    let page = "",
      length = 0;

    function flush() {
      writeFileSync(
        join(dir, "history-" + source + "-" + starts.length),
        page,
        { mode: 0o600, flag: "wx" },
      );
      starts.push(length);
      length += page.length;
      page = "";
    }

    function add(text: string) {
      let from = 0;

      while (from < text.length) {
        if (page.length >= 65535) flush();

        const end = boundary(
          text,
          Math.min(text.length, from + 65536 - page.length),
        );

        page += text.slice(from, end);
        from = end;
      }
    }

    if ("messages" in row) {
      for (const line of row.messages) {
        if (offsets.length) add("\n\n");
        offsets.push(length + page.length);
        add(line);
      }
    } else add(row.text);
    flush();

    return { id: row.id, title: row.title, length, starts, offsets };
  });

  writeFileSync(join(dir, "threads.json"), JSON.stringify(index), {
    mode: 0o600,
    flag: "wx",
  });
}

export function readSources(dir: string) {
  const rows = S.decodeSync(S.fromJsonString(indexSchema))(
    readFileSync(join(dir, "threads.json"), "utf8"),
  );

  return (id: string, offset: number, item?: number) => {
    const source = rows.findIndex((row) => row.id === id);

    if (source < 0)
      throw Error("This thread was not referenced in this request.");
    const row = rows[source];

    if (item !== undefined) {
      if (row.offsets[item - 1] === undefined)
        throw Error("No saved item with this number.");
      offset = row.offsets[item - 1];
    }

    if (offset > row.length) throw Error("Offset beyond conversation.");
    let i = row.starts.findLastIndex((start) => start <= offset);
    let text = "";

    for (; i < row.starts.length && text.length < 16000; i++) {
      const data = readFileSync(
        join(dir, "history-" + source + "-" + i),
        "utf8",
      );

      const from = Math.max(0, offset - row.starts[i]);

      if (from !== boundary(data, from))
        throw Error("Use the nextOffset from the previous page.");

      const end = boundary(
        data,
        Math.min(data.length, from + 16000 - text.length),
      );

      text += data.slice(from, end);

      if (end < data.length) break;
    }

    const nextOffset =
      offset + text.length < row.length ? offset + text.length : null;

    return { id, title: row.title, text, offset, nextOffset };
  };
}
