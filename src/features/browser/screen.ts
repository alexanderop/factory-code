import { Mount } from "@effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { BrowserAction } from "../../../shared/browser.ts";
import { download, preview } from "./client.ts";
import { Msg } from "../../app/model.ts";

const args = Schema.Struct({
  id: Schema.String,
  annotation: Schema.String,
  overlay: Schema.Boolean,
  fps: Schema.Int,
  picking: Schema.Boolean,
  region: Schema.Boolean,
  recording: Schema.Boolean,
});

type Settings = typeof args.Type;

const a = BrowserAction.cases;

function record(canvas: HTMLCanvasElement, fps: number) {
  const stream = canvas.captureStream(fps);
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

  let options = initial,
    recordAt = 0;

  let pointer: { x: number; y: number } | undefined;
  let picking = initial.picking;
  let region = initial.region;
  const overlay = document.createElement("div");
  overlay.style.cssText =
    "position:fixed;pointer-events:none;border:2px solid var(--blue);background:#449aff30;z-index:100";

  let startPoint:
    | { tab: string; x: number; y: number; left: number; top: number }
    | undefined;

  let finish: (() => void) | undefined;
  let tab = "";
  let locked = false;
  let last = "";
  let lastMove = 0;
  let timer = 0;
  const send = (action: BrowserAction) => emit(Msg.Preview({ action }));

  function update(settings: Settings) {
    options = settings;
    picking = settings.picking;
    region = settings.region;

    if (!region) {
      startPoint = undefined;
      overlay.remove();
    }

    if (settings.recording && !finish) {
      try {
        recordAt = Date.now();
        finish = record(canvas, settings.fps);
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

      if (finish && options.overlay) {
        ctx.save();
        ctx.fillStyle = "#151922de";
        ctx.fillRect(10, 10, 114, 32);
        ctx.font = "bold 15px sans-serif";
        ctx.fillStyle = "white";
        ctx.fillText(
          "REC · " + Math.floor((Date.now() - recordAt) / 1000) + "s",
          21,
          31,
        );

        if (pointer) {
          ctx.fillStyle = "#ff5d52aa";
          ctx.beginPath();
          ctx.arc(pointer.x, pointer.y, 10, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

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

  canvas.onpointerdown = (e) => {
    if (!region) return;
    const p = point(e);

    if (!p) return;
    startPoint = { ...p, left: e.clientX, top: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  };

  canvas.onpointermove = (e) => {
    pointer = point(e);

    if (!startPoint) return;
    const { left, top } = startPoint;
    Object.assign(overlay.style, {
      left: Math.min(left, e.clientX) + "px",
      top: Math.min(top, e.clientY) + "px",
      width: Math.abs(left - e.clientX) + "px",
      height: Math.abs(top - e.clientY) + "px",
    });

    if (!overlay.isConnected) document.body.append(overlay);
  };

  canvas.onpointercancel = () => {
    overlay.remove();
    startPoint = undefined;
  };

  let skip = false;
  canvas.onpointerup = (e) => {
    const start = startPoint;

    if (!start) return;
    startPoint = undefined;
    overlay.remove();
    skip = true;
    const end = point(e);

    if (!end || end.tab !== start.tab) return;

    const x = Math.floor(Math.min(start.x, end.x)),
      y = Math.floor(Math.min(start.y, end.y));

    const part = document.createElement("canvas");
    part.width = Math.round(Math.abs(start.x - end.x));
    part.height = Math.round(Math.abs(start.y - end.y));

    if (part.width < 3 || part.height < 3) return;
    part
      .getContext("2d")
      ?.drawImage(
        canvas,
        x,
        y,
        part.width,
        part.height,
        0,
        0,
        part.width,
        part.height,
      );

    const name =
      "region-" + x + "-" + y + "-" + part.width + "x" + part.height + ".png";

    const note = options.annotation.trim();

    if (note) {
      const pen = part.getContext("2d")!;
      pen.strokeStyle = "#ff4b32";
      pen.lineWidth = 5;
      pen.strokeRect(2, 2, part.width - 4, part.height - 4);
      pen.fillStyle = "#141518ed";
      pen.fillRect(4, 4, part.width - 8, 28);
      pen.fillStyle = "white";
      pen.font = "bold 15px sans-serif";
      pen.fillText(note, 10, 23, Math.max(1, part.width - 20));
    }

    part.toBlob((blob) => {
      if (!blob || signal.aborted) return;
      window.dispatchEvent(
        new CustomEvent("factory-preview-region", {
          detail: {
            owner: id,
            file: new File([blob], name, { type: "image/png" }),
          },
        }),
      );
      emit(
        Msg.PreviewEdit({
          patch: { annotation: "", region: false, large: false },
        }),
      );
    });
  };

  canvas.onclick = (e) => {
    if (skip || region) {
      skip = false;

      return;
    }

    const p = point(e);

    if (!p) return;
    canvas.focus();
    send(picking ? a.Pick.make(p) : a.Click.make(p));
  };

  canvas.onmousemove = (e) => {
    const p = point(e);

    if (!p || picking || region || performance.now() - lastMove < 150) return;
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
      overlay.remove();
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
