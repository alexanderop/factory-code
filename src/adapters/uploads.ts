import { Effect } from "effect";
import { type Attachment, maxFiles } from "../../shared/uploads.ts";
import { promptLimit } from "../../shared/contracts.ts";
import { Msg } from "../app/model.ts";
import { ReadUpload } from "../app/ports.ts";

export const readUploadLayer = ReadUpload.toLayer(
  Effect.succeed(({ id, size }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const { readText } = await import("./uploadFile.ts");
        const text = await readText(id, size, signal);

        return Msg.FileContent({ id, text });
      },
      catch: () => Msg.FileContent({ id, text: null }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

function zone(target: EventTarget | null) {
  if (!(target instanceof Element) || target.closest("[inert]")) return;

  return target.closest<HTMLElement>(
    '[data-upload-owner]:not([data-upload-owner=""])',
  );
}

export function uploadEvents(emit: (message: Msg) => void) {
  const events = new AbortController();
  const options = { signal: events.signal };
  const jobs = new Map<string, AbortController>();
  let tail = Promise.resolve();

  function attach(scope: HTMLElement, files: File[]) {
    const owner = scope.dataset.uploadOwner;

    if (!owner) return;
    const count = Number(scope.dataset.count ?? 0);

    if (files.length + count > maxFiles) {
      emit(
        Msg.UploadFolder({
          owner,
          path: "",
          error: "Attach up to 100 files per message.",
        }),
      );

      return;
    }

    for (const input of files) {
      const token = crypto.randomUUID();
      const abort = new AbortController();
      jobs.set(token, abort);

      const progress = (percent: number) => {
        if (jobs.has(token))
          emit(Msg.UploadProgress({ owner, token, name: input.name, percent }));
      };

      progress(0);
      tail = tail.then(async () => {
        if (abort.signal.aborted) return;
        let file: Attachment | null = null;
        let error = "";

        try {
          const { uploadFile } = await import("./uploadFile.ts");
          file = await uploadFile(input, abort.signal, progress);
        } catch (e) {
          error =
            input.name +
            " · " +
            (e instanceof Error ? e.message : "Upload failed.");
        }

        if (jobs.delete(token)) emit(Msg.UploadDone({ token, file, error }));
      });
    }
  }

  window.addEventListener(
    "factory-preview-region",
    (e) => {
      if (!(e instanceof CustomEvent)) return;

      const scope = document.querySelector<HTMLElement>(
        '[data-upload-owner="' + CSS.escape(e.detail.owner) + '"]',
      );

      if (scope && e.detail.file instanceof File)
        attach(scope, [e.detail.file]);
    },
    options,
  );
  window.addEventListener(
    "change",
    ({ target }) => {
      const scope = zone(target);

      if (
        scope &&
        target instanceof HTMLInputElement &&
        target.type === "file" &&
        target.files
      ) {
        attach(scope, Array.from(target.files));
        target.value = "";
      }
    },
    options,
  );

  window.addEventListener(
    "click",
    ({ target }) => {
      if (!(target instanceof Element)) return;

      const tokens = target.closest<HTMLElement>("[data-cancel-upload]")
        ?.dataset.cancelUpload;

      for (const token of tokens?.split(" ") ?? []) {
        if (!jobs.has(token)) continue;
        jobs.get(token)?.abort();
        jobs.delete(token);
        emit(Msg.UploadDone({ token, file: null, error: "" }));
      }

      const owner = zone(target)?.dataset.uploadOwner;

      if (owner && target.closest("[data-pick-folder]"))
        void window.factoryCodeDesktop?.pick(true).then(
          (path) => emit(Msg.UploadFolder({ owner, path, error: "" })),
          () =>
            emit(
              Msg.UploadFolder({
                owner,
                path: "",
                error: "Could not open the folder picker.",
              }),
            ),
        );
    },
    options,
  );

  let inline = false;
  window.addEventListener(
    "keydown",
    (e) => {
      inline = e.shiftKey && (e.ctrlKey || e.metaKey) && e.code === "KeyV";
    },
    options,
  );
  window.addEventListener(
    "keyup",
    () => {
      inline = false;
    },
    options,
  );
  window.addEventListener(
    "paste",
    (e) => {
      const scope = zone(e.target);
      const data = e.clipboardData;

      const field =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>("textarea,[data-unselected]")
          : null;

      if (
        !scope ||
        !data ||
        !field ||
        field.matches(":disabled,[aria-disabled=true]") ||
        inline
      )
        return;
      const text = data.getData("text/plain");
      const files = Array.from(data.files);

      const length =
        field instanceof HTMLTextAreaElement
          ? field.value.length - (field.selectionEnd - field.selectionStart)
          : Number(field.dataset.unselected);

      if (
        !files.length &&
        text &&
        (length + text.length > promptLimit || new Blob([text]).size >= 32768)
      )
        files.push(
          new File([text], "paste-" + Date.now() + ".txt", {
            type: "text/plain",
          }),
        );

      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      attach(scope, files);
    },
    { ...options, capture: true },
  );

  window.addEventListener(
    "dragover",
    (e) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      const scope = zone(e.target);
      e.dataTransfer.dropEffect = scope ? "copy" : "none";
      scope?.classList.add("dragging");
    },
    options,
  );
  window.addEventListener(
    "dragleave",
    (e) => {
      const scope = zone(e.target);

      if (
        !(e.relatedTarget instanceof Node) ||
        !scope?.contains(e.relatedTarget)
      )
        scope?.classList.remove("dragging");
    },
    options,
  );
  window.addEventListener(
    "drop",
    (e) => {
      const data = e.dataTransfer;

      if (!data?.types.includes("Files")) return;
      e.preventDefault();
      const scope = zone(e.target);

      if (!scope) return;
      scope.classList.remove("dragging");
      const owner = scope.dataset.uploadOwner;

      if (!owner) return;

      if (scope.dataset.sidebarId === owner)
        emit(Msg.DropOnThread({ id: owner }));

      const files = Array.from(data.files).filter((file, index) => {
        if (!data.items[index]?.webkitGetAsEntry?.()?.isDirectory) return true;
        const path = window.factoryCodeDesktop?.droppedPath(file) ?? "";
        emit(
          Msg.UploadFolder({
            owner,
            path,
            error: path ? "" : "Use the desktop app to mention folders.",
          }),
        );

        return false;
      });

      e.stopPropagation();
      attach(scope, files);
    },
    { ...options, capture: true },
  );

  return () => {
    events.abort();

    for (const job of jobs.values()) job.abort();
    jobs.clear();
  };
}
