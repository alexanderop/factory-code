import {
  getDocument,
  GlobalWorkerOptions,
  PasswordResponses,
  type PDFDocumentLoadingTask,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { fetchDocument, download } from "../viewer/binary.ts";
import { reader } from "./reader.ts";
import { initial, type Args, type Control, type Status } from "./state.ts";

GlobalWorkerOptions.workerSrc = worker;

const assets = (folder: string) =>
  new URL("/pdf-data/" + folder + "/", location.origin).href;

export function start(
  node: HTMLElement,
  args: Args,
  publish: (status: Status) => void,
) {
  const abort = new AbortController();
  const { signal } = abort;
  let status = initial.status;
  let serial = args.control.serial;
  let task: PDFDocumentLoadingTask | undefined;
  let password: ((value: string) => void) | undefined;
  let apply: ((command: Control) => void) | undefined;
  let file: Blob | undefined;

  function update(patch: Partial<Status>) {
    if (signal.aborted) return;
    status = { ...status, ...patch };
    publish(status);
  }

  async function load() {
    file = await fetchDocument(args.source, signal, "PDF");
    const data = await file.arrayBuffer();

    if (signal.aborted) return;
    task = getDocument({
      data,
      useWasm: false,
      useWorkerFetch: true,
      wasmUrl: assets("wasm"),
      cMapUrl: assets("cmaps"),
      standardFontDataUrl: assets("standard_fonts"),
      cMapPacked: true,
      maxImageSize: 24000000,
      enableXfa: false,
    });
    task.onPassword = (provide: (value: string) => void, reason: number) => {
      password = provide;
      update({
        phase:
          reason === PasswordResponses.INCORRECT_PASSWORD
            ? "incorrect"
            : "password",
      });
    };

    const doc = await task.promise;

    if (doc.numPages > 3000) {
      update({
        phase: "error",
        error: "PDF previews support up to 3,000 pages.",
      });

      return;
    }

    apply = await reader(
      node,
      doc,
      JSON.stringify(args.source),
      signal,
      update,
    );
  }

  void load().catch((error) =>
    update({
      phase: "error",
      error:
        !task && error instanceof Error
          ? error.message
          : "Unable to open this PDF. It may be damaged or unsupported.",
    }),
  );

  return {
    control(next: Control) {
      if (serial === next.serial) return;
      serial = next.serial;

      if (next.kind === "unlock" && password) {
        const field = node.parentElement?.querySelector("input[type=password]");

        if (!(field instanceof HTMLInputElement) || !field.value) return;
        const provide = password;
        password = undefined;
        update({ phase: "loading" });
        provide(field.value);
        field.value = "";
      } else if (next.kind === "download" && file) download(file, args.name);
      else apply?.(next);
    },
    destroy() {
      abort.abort();
      void task?.destroy().catch(() => undefined);
    },
  };
}
