import { Msg } from "../app/model.ts";

type Gesture = {
  readonly button: HTMLElement;
  readonly rail: HTMLElement;
  readonly id: number;
  readonly action: string;
  readonly origin: number;
  y: number;
  rows: HTMLElement[];
  cancelled: boolean;
};

export function sweepEvents(emit: (message: Msg) => void, signal: AbortSignal) {
  let active: Gesture | undefined;
  let frame = 0;
  let ignore: HTMLElement | undefined;

  function finish() {
    cancelAnimationFrame(frame);

    for (const row of active?.rows ?? []) row.classList.remove("swept");
    active = undefined;
  }

  function draw(g: Gesture) {
    if (g.cancelled || !g.button.isConnected) return;
    const rows = Array.from(g.rail.querySelectorAll<HTMLElement>("[data-row]"));
    const first = rows.findIndex((r) => r.contains(g.button));

    if (first < 0) return;
    const last = rows.findIndex((r) => r.getBoundingClientRect().bottom >= g.y);
    const to = last < 0 ? rows.length - 1 : last;

    const next = rows
      .slice(Math.min(first, to), Math.max(first, to) + 1)
      .filter(
        (r) =>
          r.querySelector<HTMLElement>("[data-quick]:enabled")?.dataset
            .quick === g.action,
      );

    for (const row of g.rows)
      if (!next.includes(row)) row.classList.remove("swept");

    for (const row of next) row.classList.add("swept");
    g.rows = next;
  }

  function tick() {
    const g = active;

    if (!g || g.cancelled || !g.button.isConnected) return;
    const bounds = g.rail.getBoundingClientRect();
    const step = g.y < bounds.top + 28 ? -9 : g.y > bounds.bottom - 28 ? 9 : 0;

    if (step) {
      g.rail.scrollTop += step;
      draw(g);
    }

    frame = requestAnimationFrame(tick);
  }

  window.addEventListener(
    "pointerdown",
    (e) => {
      ignore = undefined;

      if (
        active ||
        e.button !== 0 ||
        !e.isPrimary ||
        !(e.target instanceof Element)
      )
        return;
      const button = e.target.closest<HTMLElement>("[data-quick]:enabled");
      const rail = button?.closest<HTMLElement>(".groups");
      const action = button?.dataset.quick;

      if (!button || !rail || !action) return;
      button.setPointerCapture(e.pointerId);
      active = {
        button,
        rail,
        id: e.pointerId,
        action,
        origin: e.clientY,
        y: e.clientY,
        rows: [],
        cancelled: false,
      };
    },
    { signal },
  );

  window.addEventListener(
    "pointermove",
    (e) => {
      const g = active;

      if (!g || g.cancelled || e.pointerId !== g.id) return;
      g.y = e.clientY;

      if (!g.rows.length) {
        if (Math.abs(g.origin - g.y) < 5) return;
        frame = requestAnimationFrame(tick);
      }

      draw(g);
    },
    { signal },
  );

  window.addEventListener(
    "keydown",
    (e) => {
      if (!active || e.key !== "Escape") return;
      e.preventDefault();
      active.cancelled = true;

      for (const row of active.rows) row.classList.remove("swept");
    },
    { signal, capture: true },
  );

  window.addEventListener(
    "pointerup",
    (e) => {
      const g = active;

      if (!g || e.pointerId !== g.id) return;
      finish();

      if (!g.cancelled && !g.rows.length) return;
      // A drag also produces a click on the captured button.
      ignore = g.button;

      if (
        g.cancelled ||
        !g.button.isConnected ||
        g.rows.some((r) => !r.isConnected)
      )
        return;
      emit(
        Msg.Sweep({
          ids: g.rows.map((r) => r.dataset.row ?? ""),
          action: g.action,
        }),
      );
    },
    { signal },
  );
  window.addEventListener(
    "click",
    (e) => {
      if (
        ignore &&
        e.detail &&
        e.target instanceof Node &&
        ignore.contains(e.target)
      ) {
        e.preventDefault();
        e.stopPropagation();
      }

      ignore = undefined;
    },
    { signal, capture: true },
  );
  window.addEventListener("pointercancel", finish, { signal });
  window.addEventListener("blur", finish, { signal });

  return finish;
}
