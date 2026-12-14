import { Predicate } from "effect";

type Scale = (factor: number, x: number, y: number) => void;

export function gestures(node: HTMLElement, signal: AbortSignal, scale: Scale) {
  const options = { signal, passive: false };

  function zoom(event: Event, factor: number, x: number, y: number) {
    event.preventDefault();
    const rect = node.getBoundingClientRect();

    if (Number.isFinite(factor) && factor > 0)
      scale(factor, x - rect.left, y - rect.top);
  }

  node.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey)
        zoom(e, Math.exp(-e.deltaY * 0.005), e.clientX, e.clientY);
    },
    options,
  );

  let last = 1;
  node.addEventListener(
    "gesturestart",
    (e) => {
      e.preventDefault();
      last = 1;
    },
    options,
  );
  node.addEventListener(
    "gesturechange",
    (e) => {
      if ("scale" in e && Predicate.isNumber(e.scale)) {
        const rect = node.getBoundingClientRect();

        const x =
          "clientX" in e && Predicate.isNumber(e.clientX)
            ? e.clientX
            : rect.left + rect.width / 2;

        const y =
          "clientY" in e && Predicate.isNumber(e.clientY)
            ? e.clientY
            : rect.top + rect.height / 2;

        zoom(e, e.scale / last, x, y);
        last = e.scale;
      }
    },
    options,
  );

  if ("ongesturestart" in window) return;

  function distance(a: Touch, b: Touch) {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  node.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 2) last = distance(e.touches[0], e.touches[1]);
    },
    options,
  );
  node.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length !== 2) return;
      const [a, b] = e.touches;
      const next = distance(a, b);
      zoom(
        e,
        next / last,
        (a.clientX + b.clientX) / 2,
        (a.clientY + b.clientY) / 2,
      );
      last = next;
    },
    options,
  );
}
