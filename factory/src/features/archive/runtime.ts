import { navigation } from "./navigation.ts";
import { Mount } from "@effect/ui";
import { Effect, Queue, Schema as S, Stream } from "effect";
import { download, fetchDocument } from "../viewer/binary.ts";
import { language } from "../viewer/state.ts";
import { Args, Events } from "./state.ts";
import { Reply, type Request } from "./protocol.ts";

const valid = S.is(Reply);

function picture(data: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(data);
  });
}

function start(node: HTMLElement, args: Args, emit: (event: Events) => void) {
  const abort = new AbortController();

  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });

  let file: Blob | undefined;
  let entry: Blob | undefined;
  const restore = navigation(node, abort.signal);
  let folder = args.folder;
  let page = args.page;
  let control = args.control;
  let pending: number | undefined;
  let timer: number | undefined;
  const panel = node.querySelector<HTMLElement>(".viewer-body")!;

  function release() {
    window.clearTimeout(timer);
    worker.terminate();
    abort.abort();
    panel.replaceChildren();
    file = entry = undefined;
  }

  function fail(message: string) {
    if (abort.signal.aborted) return;
    release();
    emit(Events.Failed({ message }));
  }

  function begin(request: Request) {
    pending = request.id;
    timer = window.setTimeout(() => fail("Archive preview timed out."), 20000);
    worker.postMessage(request);
  }

  async function display(blob: Blob, mime: string, id: number) {
    const path = control.path;
    entry = blob;

    if (mime === "text/plain") {
      const text = await blob.text();

      if (control.id !== id || abort.signal.aborted) return;
      const pre = document.createElement("pre");
      pre.className = "viewer-code";
      const code = document.createElement("code");
      code.textContent = text;
      pre.append(code);
      panel.replaceChildren(pre);
      emit(Events.File({ format: "text" }));
      const lang = language(path);

      if (lang && text.length <= 32000) {
        const { color } = await import("../markdown/syntax.ts");

        if (code.isConnected) color(code, lang);
      }
    } else if (mime.startsWith("image/")) {
      const url = await picture(blob.slice(0, blob.size, mime));

      if (control.id !== id || abort.signal.aborted) return;
      const image = document.createElement("img");
      image.alt = path;
      image.onerror = () => {
        if (control.id === id && !abort.signal.aborted)
          emit(Events.File({ format: "binary" }));
      };

      image.src = url;
      panel.replaceChildren(image);
      emit(Events.File({ format: "image" }));
    } else emit(Events.File({ format: "binary" }));
  }

  worker.onerror = () => fail("The archive reader stopped unexpectedly.");
  worker.onmessage = (event: MessageEvent<unknown>) => {
    const reply = event.data;

    if (!valid(reply)) return fail("Unexpected archive data.");

    if (pending !== reply.id) return;
    pending = undefined;
    window.clearTimeout(timer);

    if (reply.id !== control.id || abort.signal.aborted) return;

    if ("items" in reply) {
      emit(Events.Listed({ items: reply.items, skipped: reply.skipped }));
    } else if ("blob" in reply) {
      void display(reply.blob, reply.mime, reply.id).catch(() => {
        if (control.id === reply.id && !abort.signal.aborted)
          emit(Events.Problem({ message: "Unable to display this file." }));
      });
    } else if (reply.locked)
      emit(Events.Locked({ incorrect: control.kind === "unlock" }));
    else if (!control.path) fail(reply.error);
    else emit(Events.Problem({ message: reply.error }));
  };

  void fetchDocument(args.source, abort.signal, "Archive").then(
    (blob) => {
      if (abort.signal.aborted) return;
      file = blob;
      begin({ id: 0, name: args.name, blob });
    },
    (error) =>
      fail(error instanceof Error ? error.message : "Archive unavailable."),
  );

  function send(args: Args) {
    if (abort.signal.aborted) return;
    const next = args.control;

    if (args.folder !== folder || args.page !== page) {
      const previous = folder;
      page = args.page;
      folder = args.folder;

      if (!node.querySelector("input[type=search]:focus"))
        restore(previous.slice(0, -1));
    }

    if (next.id === control.id || abort.signal.aborted) return;
    const { id, path, kind } = next;
    const previous = control;
    control = next;

    if (kind === "read")
      node.querySelector<HTMLButtonElement>(".archive-back")?.focus();

    if (kind === "back") {
      restore(previous.path);
      pending = undefined;
      window.clearTimeout(timer);
      entry = undefined;
      panel.replaceChildren();

      return;
    }

    if (kind === "download" && file) {
      download(file, args.name);

      return;
    }

    if (kind === "save" && entry) {
      download(entry, path);

      return;
    }

    if (kind === "copy") {
      void navigator.clipboard.writeText(panel.textContent ?? "").then(
        () => {
          if (control.id === id) emit(Events.Copied({ error: "" }));
        },
        () => {
          if (control.id === id)
            emit(
              Events.Copied({
                error: "Copy failed. Select the text to copy it.",
              }),
            );
        },
      );

      return;
    }

    let password = "";

    if (kind === "unlock") {
      const input = node.querySelector<HTMLInputElement>(
        "input[type=password]",
      );

      if (!input?.value) return;
      password = input.value;
      input.value = "";
    }

    window.clearTimeout(timer);
    begin({ id, path, password });
  }

  return { send, release };
}

export const mount = Mount.makeStream(
  "ArchiveReader",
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
          Effect.sync(() => reader.send(next)),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
