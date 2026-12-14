import { Effect, Schema as S } from "effect";
import { Msg } from "../app/model.ts";
import { SaveTerminal } from "../app/ports.ts";
import { TerminalLayout, validLayout } from "../features/terminal/layout.ts";

const key = "factory-code.terminals.v1";

const decode = S.decodeSync(
  S.fromJsonString(S.Record(S.String, TerminalLayout)),
);

export function terminalLayouts() {
  try {
    const stored = decode(localStorage.getItem(key) ?? "{}");

    return Object.fromEntries(
      Object.entries(stored).filter(([, layout]) => validLayout(layout)),
    );
  } catch {
    return {};
  }
}

export const terminalLayer = SaveTerminal.toLayer(
  Effect.succeed(({ id, layout }) =>
    Effect.sync(() => {
      try {
        const saved = terminalLayouts();
        delete saved[id];
        localStorage.setItem(
          key,
          JSON.stringify({
            ...Object.fromEntries(Object.entries(saved).slice(-199)),
            [id]: layout,
          }),
        );

        return Msg.ShellSaved({ error: "" });
      } catch {
        return Msg.ShellSaved({ error: "Could not save terminal layout." });
      }
    }),
  ),
);

function handle(target: EventTarget | null) {
  if (!(target instanceof HTMLElement) || !target.matches(".shell-resizer"))
    return;
  const { thread: id, group, divider } = target.dataset;

  if (!id || !group) return;
  const index = Number(divider);
  const parent = target.parentElement!;
  const vertical = target.getAttribute("aria-orientation") === "horizontal";

  const start =
    index === -1
      ? parent.offsetHeight
      : Number(target.getAttribute("aria-valuenow"));

  const scale =
    index === -1
      ? -1
      : 1000 / (vertical ? parent.clientHeight : parent.clientWidth);

  const resize = (value: number | null, commit = true) => {
    return Msg.ShellSize({
      id,
      group,
      index,
      commit,
      value: value === null ? null : Math.round(value),
    });
  };

  return { target, index, start, scale, vertical, resize };
}

export function terminalEvents(emit: (msg: Msg) => void) {
  const controller = new AbortController();
  const options = { signal: controller.signal };

  type Handle = NonNullable<ReturnType<typeof handle>>;

  let drag:
    | { handle: Handle; pointer: number; start: number; value: number }
    | undefined;

  function cancel() {
    if (!drag) return;
    emit(drag.handle.resize(null, false));
    drag = undefined;
  }

  window.addEventListener(
    "pointerdown",
    (e) => {
      const h = handle(e.target);

      if (!h || drag || e.button !== 0 || !e.isPrimary) return;
      h.target.setPointerCapture(e.pointerId);
      drag = {
        handle: h,
        pointer: e.pointerId,
        start: h.vertical ? e.clientY : e.clientX,
        value: h.start,
      };
    },
    options,
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!drag || drag.pointer !== e.pointerId) return;
      const h = drag.handle;
      const delta = (h.vertical ? e.clientY : e.clientX) - drag.start;
      drag.value = h.start + delta * h.scale;
      emit(h.resize(drag.value, false));
    },
    options,
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      if (!drag || drag.pointer !== e.pointerId) return;
      const { handle: h, value } = drag;
      drag = undefined;
      emit(value === h.start ? h.resize(null, false) : h.resize(value));
    },
    options,
  );
  window.addEventListener("pointercancel", cancel, options);
  window.addEventListener("blur", cancel, options);
  window.addEventListener(
    "dblclick",
    (e) => {
      const h = handle(e.target);

      if (h) emit(h.resize(null));
    },
    options,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && drag) {
        e.preventDefault();
        cancel();

        return;
      }

      const h = handle(e.target);

      if (!h || e.ctrlKey || e.metaKey || e.altKey || drag) return;

      const delta =
        e.key === (h.vertical ? "ArrowUp" : "ArrowLeft")
          ? -1
          : e.key === (h.vertical ? "ArrowDown" : "ArrowRight")
            ? 1
            : 0;

      if (!delta && e.key !== "Enter") return;
      e.preventDefault();
      const step = (e.shiftKey ? 2 : 1) * (h.index === -1 ? -24 : 40);
      emit(h.resize(delta ? h.start + step * delta : null));
    },
    { ...options, capture: true },
  );

  return () => controller.abort();
}
