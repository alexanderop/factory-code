import { Mount } from "@effect/ui";
import { Effect, Queue, Schema as S, Stream } from "effect";
import { download, fetchDocument } from "../viewer/binary.ts";
import { Args, Events, exportPage } from "./state.ts";
import { Reply, type Request, type Grid } from "./protocol.ts";

const valid = S.is(Reply);

function start(node: HTMLElement, args: Args, emit: (event: Events) => void) {
  const abort = new AbortController();

  const worker = new Worker(new URL("./sqliteWorker.ts", import.meta.url), {
    type: "module",
  });

  let file: Blob | undefined;
  let grid: Grid | null = null;
  let control = args.control;
  let timer: number | undefined;
  let delay: number | undefined;
  let active: number | undefined;
  let queued: Request | undefined;

  function release() {
    window.clearTimeout(timer);
    window.clearTimeout(delay);
    abort.abort();
    worker.terminate();
    file = undefined;
    grid = null;
    queued = undefined;
  }

  function fail(problem: string) {
    if (abort.signal.aborted) return;
    release();
    emit(Events.Failed({ problem }));
  }

  function run(request: Request) {
    if (active !== undefined) {
      queued = request;

      return;
    }

    active = request.id;
    timer = window.setTimeout(
      () => fail("The SQLite preview timed out. Reload to try again."),
      15000,
    );
    worker.postMessage(request);
  }

  worker.onerror = () => fail("The SQLite reader stopped unexpectedly.");
  worker.onmessage = (e: MessageEvent<unknown>) => {
    const reply = e.data;

    if (abort.signal.aborted) return;

    if (!valid(reply) || reply.id !== active)
      return fail("Unexpected database response.");
    window.clearTimeout(timer);
    active = undefined;

    if ("error" in reply) return fail(reply.error);

    if (queued) {
      const request = queued;
      queued = undefined;
      run(request);
    } else if (reply.id === control.id) {
      grid = reply.grid;
      emit(Events.Ready(reply));
    }
  };

  void fetchDocument(args.source, abort.signal, "SQLite").then(
    (blob) => {
      if (abort.signal.aborted) return;
      file = blob;
      run({ id: control.id, query: control.query, file });
    },
    (error) =>
      fail(error instanceof Error ? error.message : "Database unavailable."),
  );

  node.addEventListener(
    "keydown",
    (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "a")
        return;

      if (
        !(event.target instanceof HTMLElement) ||
        !event.target.closest(".viewer-grid")
      )
        return;
      const table = node.querySelector("table");

      if (!table) return;
      event.preventDefault();
      const range = document.createRange();
      range.selectNodeContents(table);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    },
    { signal: abort.signal },
  );

  function send(next: Args["control"]) {
    if (next.id === control.id || abort.signal.aborted) return;
    control = next;
    const { id, query, kind } = control;
    window.clearTimeout(delay);
    queued = undefined;

    if (kind === "select")
      node
        .querySelector<HTMLElement>(".db-trigger")
        ?.focus({ preventScroll: true });

    if (kind === "load" || kind === "select") run({ id, query });

    if (kind === "filter")
      delay = window.setTimeout(() => run({ id, query }), 180);

    if (kind === "download" && file) download(file, args.name);

    if (kind === "csv" && grid)
      download(
        new Blob([exportPage(grid, ",")], { type: "text/csv;charset=utf-8" }),
        "table-page-" + (query.page + 1) + ".csv",
      );

    if (kind === "copy" && grid) {
      const notice = (message: string) => {
        if (!abort.signal.aborted) emit(Events.Notice({ id, message }));
      };

      void navigator.clipboard.writeText(exportPage(grid, "\t")).then(
        () => notice("Page copied"),
        () => notice("Could not copy this page."),
      );
    }
  }

  return { release, send };
}

export const mount = Mount.makeStream(
  "DatabaseSnapshot",
  { args: Args },
  (node: HTMLElement, args, changes) =>
    Stream.callback<Events>(
      Effect.fnUntraced(function* (queue) {
        const reader = yield* Effect.acquireRelease(
          Effect.sync(() =>
            start(node, args, (event) => Queue.offerUnsafe(queue, event)),
          ),
          (r) => Effect.sync(r.release),
        );

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => reader.send(next.control)),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
