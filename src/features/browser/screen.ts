import { Mount } from "@effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { BrowserAction } from "../../../shared/browser.ts";
import { download, preview } from "./client.ts";
import { Msg } from "../../app/model.ts";

const args = Schema.Struct({
  id: Schema.String,
  picking: Schema.Boolean,
  recording: Schema.Boolean,
});

type Settings = typeof args.Type;

const a = BrowserAction.cases;

function record(canvas: HTMLCanvasElement) {
  const stream = canvas.captureStream(10);
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };

  recorder.onstop = () => {
    for (const track of stream.getTracks()) track.stop();

    if (!chunks.length) return;
    const url = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
    download(url, "webm");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  recorder.start(1000);

  return () => {
    if (recorder.state !== "inactive") recorder.stop();
  };
}

function start(node: HTMLElement, initial: Settings, emit: (msg: Msg) => void) {
  const { id } = initial;
  const controller = new AbortController();
  const { signal } = controller;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "Browser viewport");
  canvas.hidden = true;
  node.append(canvas);
  let picking = initial.picking;
  let finish: (() => void) | undefined;
  let tab = "";
  let locked = false;
  let last = "";
  let lastMove = 0;
  let timer = 0;
  const send = (action: BrowserAction) => emit(Msg.Preview({ action }));

  function update(settings: Settings) {
    picking = settings.picking;

    if (settings.recording && !finish) {
      try {
        finish = record(canvas);
      } catch {
        emit(
          Msg.PreviewEdit({
            patch: {
              recording: false,
              error: "Video recording is unavailable.",
            },
          }),
        );
      }
    } else if (!settings.recording && finish) {
      finish();
      finish = undefined;
    }
  }

  async function frame() {
    if (signal.aborted) return;
    let interval = 800;

    try {
      if (document.hidden) return;
      const { info, image } = await preview(id, a.Frame.make({}), signal);

      if (signal.aborted) return;

      if (tab !== info.active) {
        finish?.();
        finish = undefined;
        canvas.hidden = true;
      }

      tab = info.active;
      locked = info.agent && !info.taken;
      const state = JSON.stringify(info);

      if (last !== state) {
        last = state;
        emit(Msg.PreviewFrame({ id, info }));
      }

      if (!image) return;

      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(image), (c) => c.charCodeAt(0))], {
          type: "image/jpeg",
        }),
      );

      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }

      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      canvas.hidden = false;
      interval = 145;
    } catch (e) {
      if (!signal.aborted)
        emit(
          Msg.PreviewError({
            id,
            message: e instanceof Error ? e.message : String(e),
          }),
        );
    } finally {
      if (!signal.aborted) timer = window.setTimeout(frame, interval);
    }
  }

  function point(e: MouseEvent) {
    if (locked || !tab || canvas.hidden) return;
    const box = canvas.getBoundingClientRect();

    const scale = Math.min(
      box.width / canvas.width,
      box.height / canvas.height,
    );

    const x = (e.clientX - box.left - box.width / 2) / scale + canvas.width / 2;

    const y =
      (e.clientY - box.top - box.height / 2) / scale + canvas.height / 2;

    if (x >= 0 && y >= 0 && x < canvas.width && y < canvas.height)
      return { tab, x, y };
  }

  canvas.onclick = (e) => {
    const p = point(e);

    if (!p) return;
    canvas.focus();
    send(picking ? a.Pick.make(p) : a.Click.make(p));
  };

  canvas.onmousemove = (e) => {
    const p = point(e);

    if (!p || picking || performance.now() - lastMove < 150) return;
    lastMove = performance.now();
    send(a.Move.make(p));
  };

  canvas.onwheel = (e) => {
    const p = point(e);

    if (!p) return;
    e.preventDefault();
    send(a.Scroll.make({ ...p, dx: e.deltaX, dy: e.deltaY }));
  };

  canvas.onpaste = (e) => {
    if (locked || !tab) return;
    e.preventDefault();
    send(
      a.Type.make({ tab, text: e.clipboardData?.getData("text/plain") ?? "" }),
    );
  };

  canvas.onkeydown = (e) => {
    if (
      locked ||
      !tab ||
      e.isComposing ||
      ["Meta", "Shift", "Alt", "Control"].includes(e.key)
    )
      return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      emit(Msg.PreviewEdit({ patch: { drawer: "find", text: "" } }));

      return;
    }

    if (e.key === "Escape") {
      canvas.blur();

      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v") return;
    e.stopPropagation();
    e.preventDefault();

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key.charCodeAt(0) > 126) send(a.Type.make({ tab, text: e.key }));
      else send(a.Press.make({ tab, key: e.key }));

      return;
    }

    const key = [
      e.ctrlKey && "Control",
      e.metaKey && "Meta",
      e.altKey && "Alt",
      e.shiftKey && "Shift",
      e.key,
    ]
      .filter(Boolean)
      .join("+");

    send(a.Press.make({ tab, key }));
  };

  void frame();

  return {
    update,
    dispose() {
      controller.abort();
      window.clearTimeout(timer);
      finish?.();
      canvas.remove();
    },
  };
}

export const screen = Mount.makeStream(
  "ThreadBrowser",
  { args },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<Msg>(
      Effect.fnUntraced(function* (queue) {
        const client = yield* Effect.acquireRelease(
          Effect.sync(() =>
            start(node, initial, (msg) => Queue.offerUnsafe(queue, msg)),
          ),
          (client) => Effect.sync(() => client.dispose()),
        );

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => client.update(next)),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
