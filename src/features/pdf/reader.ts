import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  anchor,
  layout,
  pageAt,
  project,
  type Position,
  type Size,
} from "./layout.ts";
import { sheet, viewport } from "./page.ts";
import { gestures } from "./gestures.ts";
import { indexer } from "./indexer.ts";
import type { Hit } from "./search.ts";
import type { Control, Status } from "./state.ts";

const positions = new Map<string, Position & { rotation: number }>();

export async function reader(
  node: HTMLElement,
  doc: PDFDocumentProxy,
  key: string,
  signal: AbortSignal,
  update: (s: Partial<Status>) => void,
) {
  const first = await doc.getPage(1);

  if (signal.aborted) return;
  const saved = positions.get(key);
  let zoom = saved?.zoom ?? 0;
  let rotation = saved?.rotation ?? 0;
  const size = viewport(first, rotation);
  const sizes: Size[] = Array.from({ length: doc.numPages }, () => size);
  const space = document.createElement("div");
  space.className = "pdf-space";
  node.replaceChildren(space);
  const visible = new Map<number, ReturnType<typeof sheet>>();
  const search = indexer(doc);
  let pages = layout(sizes, node.clientWidth, zoom).pages;
  let frame = 0;
  let hits: Hit[] = [];
  let current = 0;
  let reveal = false;
  let page = 0;
  let percent = 0;
  let fit = false;

  function highlight(i: number) {
    const target = hits[current];

    const mark = visible.get(i)?.highlight(
      hits.filter((hit) => hit.page === i),
      target,
    );

    if (reveal && mark) {
      reveal = false;
      const view = node.getBoundingClientRect();
      const bounds = mark.getBoundingClientRect();
      node.scrollBy({
        top: Math.max(
          pages[i].top - 14 - node.scrollTop,
          bounds.top - view.top - node.clientHeight / 3,
        ),
        left:
          bounds.left < view.left || bounds.right > view.right
            ? bounds.left - view.left - 30
            : 0,
      });
    }
  }

  function place(i: number) {
    const box = pages[i];
    const entry = sheet(i, box, rotation);
    visible.set(i, entry);
    space.append(entry.node);
    void doc
      .getPage(i + 1)
      .then(async (pdf) => {
        if (visible.get(i) !== entry) return;
        const actual = viewport(pdf, rotation);

        if (
          actual.width !== sizes[i].width ||
          actual.height !== sizes[i].height
        ) {
          const spot = position();
          sizes[i] = actual;
          reflow(spot);

          return;
        }

        await entry.draw(pdf);

        if (visible.get(i) === entry) highlight(i);
      })
      .catch(() => {
        if (visible.get(i) === entry)
          entry.node.textContent = "Unable to display page " + (i + 1) + ".";
      });

    return entry;
  }

  let lastPosition = saved;
  let targetPage: number | undefined;

  function render() {
    lastPosition = { ...position(), rotation };
    frame = 0;
    const top = node.scrollTop;
    const height = node.clientHeight;
    const firstVisible = pageAt(pages, top + 14);
    const firstBox = pages[firstVisible];

    const visibleHeight = Math.min(
      firstBox.height,
      firstBox.top + firstBox.height - top,
    );

    const leading =
      visibleHeight >= Math.min(firstBox.height, height) * 0.5
        ? firstVisible
        : Math.min(pages.length - 1, firstVisible + 1);

    if (
      targetPage !== undefined &&
      Math.abs(
        top - Math.min(node.scrollHeight - height, pages[targetPage].top - 14),
      ) > 1
    )
      targetPage = undefined;
    const center = targetPage ?? leading;

    const start = Math.max(
      firstVisible - 4,
      pageAt(pages, top - height * 0.55),
    );

    const end = Math.min(
      pageAt(pages, top + height) + 4,
      pageAt(pages, top + height * 1.55),
    );

    for (const [i, entry] of visible) {
      if (i < start || i > end) {
        entry.remove();
        visible.delete(i);
      }
    }

    for (let i = start; i <= end; i++) {
      const entry = visible.get(i) ?? place(i);
      entry.node.style.top = pages[i].top + "px";
      entry.node.style.left = pages[i].left + "px";
    }

    const next = Math.round(100 * pages[center].scale);

    if (page !== center + 1 || next !== percent || fit !== (zoom === 0)) {
      page = center + 1;
      percent = next;
      fit = zoom === 0;
      update({ page, percent, fit });
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function position(x = node.clientWidth / 2, y = 0) {
    return anchor(pages, zoom, node.scrollLeft + x, node.scrollTop + y);
  }

  function clear() {
    for (const entry of visible.values()) entry.remove();
    visible.clear();
  }

  function reflow(spot: Position, x = node.clientWidth / 2, y = 0) {
    clear();
    const next = layout(sizes, node.clientWidth, zoom);
    pages = next.pages;
    space.style.width = next.width + "px";
    space.style.height = next.height + "px";
    const { left, top } = project(pages, spot);
    node.scrollTo(left - x, top - y);
    schedule();
  }

  function scale(
    factor: number,
    x = node.clientWidth / 2,
    y = node.clientHeight / 2,
  ) {
    const spot = position(x, y);
    zoom = Math.max(0.1, Math.min(6, pages[spot.index].scale * factor));
    reflow(spot, x, y);
  }

  function jump(number: number) {
    const i = Math.max(0, Math.min(pages.length - 1, Math.round(number) - 1));
    targetPage = i;
    node.scrollTop = pages[i].top - 14;
    schedule();
  }

  function select(index: number) {
    current = hits.length ? (index + hits.length) % hits.length : 0;
    reveal = !!hits.length;

    if (reveal) jump(hits[current].page + 1);

    for (const i of visible.keys()) highlight(i);
    update({ count: hits.length, current: hits.length ? current + 1 : 0 });
  }

  const observer = new ResizeObserver(() => reflow(position()));
  observer.observe(node);
  node.addEventListener("scroll", schedule, { signal });
  gestures(node, signal, scale);
  signal.addEventListener(
    "abort",
    () => {
      if (lastPosition) {
        positions.delete(key);
        positions.set(key, lastPosition);

        if (positions.size > 40)
          positions.delete(positions.keys().next().value!);
      }

      cancelAnimationFrame(frame);
      observer.disconnect();
      search.cancel();
      clear();
    },
    { once: true },
  );
  reflow(
    saved ?? { index: 0, x: 0.5, y: 0, zoom },
    node.clientWidth / 2,
    saved ? 0 : 14,
  );
  update({ phase: "ready", pages: pages.length });

  return ({ kind, amount, query }: Control) => {
    if (kind === "jump") jump(amount);

    if (kind === "zoom") scale(amount);

    if (kind === "fit") {
      zoom = 0;
      reflow(position());
    }

    if (kind === "rotate") {
      const spot = position();
      const index = Math.max(0, page - 1);
      rotation = (rotation + 90) % 360;

      for (let i = 0; i < sizes.length; i++) {
        const { height, width } = sizes[i];
        sizes[i] = { width: height, height: width };
      }

      reflow({ ...spot, index, x: 0.5, y: 0 });
      jump(index + 1);
    }

    if (kind === "match" && hits.length) select(current + amount);

    if (kind === "dismiss") node.focus({ preventScroll: true });

    if (kind === "find" || kind === "dismiss") {
      hits = [];
      select(0);
      update({ progress: 0, limited: false });
      search.find(
        query,
        (progress) => update({ progress }),
        (matches, limited) => {
          hits = matches;
          select(0);
          update({ progress: pages.length, limited });
        },
      );
    }
  };
}
