import initSqlJs from "sql.js";
import url from "sql.js/dist/sql-wasm-browser.wasm?url";
import { inspect, PreviewError } from "./database.ts";
import type { Reply, Request } from "./protocol.ts";

let database: ReturnType<typeof inspect> | undefined;

async function respond({ id, query, file }: Request): Promise<Reply> {
  try {
    if (file) {
      const SQL = await initSqlJs({
        locateFile: () => new URL(url, self.location.href).href,
      });

      database = inspect(SQL, new Uint8Array(await file.arrayBuffer()));
    }

    if (!database) throw new PreviewError("Reopen the database.");
    const { catalog } = database;

    try {
      const grid = catalog.tables.length ? database.read(query) : null;

      return { id, catalog, grid, problem: "" };
    } catch (error) {
      return {
        id,
        catalog,
        grid: null,
        problem:
          error instanceof PreviewError
            ? error.message
            : "This table cannot be displayed. Try another table or reload the file.",
      };
    }
  } catch (error) {
    return {
      id,
      error:
        error instanceof PreviewError
          ? error.message
          : "Could not read the SQLite database. Check for damage or unsupported features.",
    };
  }
}

self.onmessage = (event: MessageEvent<Request>) => {
  void respond(event.data).then((reply) => self.postMessage(reply));
};
