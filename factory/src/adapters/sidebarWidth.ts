import { Msg } from "../app/model.ts";
import { clampWidth, maximum, minimum } from "../features/threads/width.ts";

function edge(target: EventTarget | null) {
  return target instanceof HTMLElement &&
    target.classList.contains("sidebar-edge")
    ? target
    : undefined;
}

export function widthEvents(emit: (message: Msg) => void, signal: AbortSignal) {
  let drag:
    { id: number; origin: number; start: number; width: number } | undefined;

  function resize(width: number | null, commit = true) {
    emit(Msg.ResizeSidebar({ width, commit }));
  }

  function cancel() {
    if (!drag) return;
    drag = undefined;
    resize(null, false);
  }

  window.addEventListener(
    "resize",
    () => {
      cancel();
      emit(Msg.WindowWidth({ width: window.innerWidth }));
    },
    { signal },
  );

  window.addEventListener(
    "pointerdown",
    (e) => {
      const handle = edge(e.target);

      if (!handle || e.button !== 0 || !e.isPrimary || drag) return;
      // As the divider moves, a draggable thread can slide under the press
      // point. Suppress native drag initiation for this resize gesture.
      e.preventDefault();
      handle.focus({ preventScroll: true });
      const start = Number(handle.getAttribute("aria-valuenow"));
      handle.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, origin: e.clientX, start, width: start };
    },
    { signal },
  );

  window.addEventListener(
    "pointermove",
    (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const { start, origin } = drag;
      const delta = e.clientX - origin;

      if (Math.abs(delta) < 3 && drag.width === start) return;
      const value = start + delta;
      const threshold = start ? minimum - 20 : 8;

      const width =
        value < threshold ? 0 : clampWidth(value, window.innerWidth);

      if (width === drag.width) return;
      drag.width = width;
      resize(width, false);
    },
    { signal },
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const { width, start } = drag;
      drag = undefined;

      if (start === width) {
        resize(null, false);

        if (!start) emit(Msg.Toggle({ key: "side" }));
      } else resize(width);
    },
    { signal },
  );
  window.addEventListener("pointercancel", cancel, { signal });
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener(
    "dblclick",
    (e) => {
      if (edge(e.target)) resize(null);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && drag) {
        e.preventDefault();
        cancel();

        return;
      }

      const handle = edge(e.target);

      if (!handle || e.ctrlKey || e.metaKey || e.altKey || drag) return;
      const width = Number(handle.getAttribute("aria-valuenow"));
      const step = e.shiftKey ? 48 : 16;

      switch (e.key) {
        case "Enter":
          emit(Msg.Toggle({ key: "side" }));
          break;
        case "Home":
          resize(0);
          break;
        case "End":
          resize(maximum(window.innerWidth));
          break;
        case "ArrowLeft":
          resize(
            width <= minimum ? 0 : clampWidth(width - step, window.innerWidth),
          );
          break;
        case "ArrowRight":
          resize(clampWidth(width + step, window.innerWidth));
          break;
        default:
          return;
      }

      e.preventDefault();
    },
    { signal, capture: true },
  );
}
