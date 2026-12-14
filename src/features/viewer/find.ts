import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S, Stream } from "effect";

const args = S.Struct({ query: S.String, index: S.Int });
const limit = 2000;

function matches(root: Element, query: string) {
  const pattern = new RegExp(
    query.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&"),
    "giu",
  );

  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  // One line of highlighted source can span many text nodes.
  let group: Element | null = null;
  let content = "";
  let spans: { node: Node; offset: number }[] = [];

  const flush = () => {
    if (!spans.length) return;
    let pos = 0;

    for (const result of content.matchAll(pattern)) {
      if (ranges.length >= limit) break;
      const start = result.index;
      const end = start + result[0].length;

      while (pos + 1 < spans.length && spans[pos + 1].offset <= start) pos++;
      const range = new Range();
      range.setStart(spans[pos].node, start - spans[pos].offset);

      while (pos + 1 < spans.length && spans[pos + 1].offset < end) pos++;
      range.setEnd(spans[pos].node, end - spans[pos].offset);
      ranges.push(range);
    }

    spans = [];
    content = "";
  };

  while (walker.nextNode() && ranges.length < limit) {
    const node = walker.currentNode;
    const parent = node.parentElement;

    if (!parent || !node.textContent || parent.closest(".md-bar,.katex-mathml"))
      continue;
    const block = parent.closest("p,li,pre,td,th,h1,h2,h3,h4,h5,h6");

    if (block !== group) flush();
    group = block;
    spans.push({ node, offset: content.length });
    content += node.textContent;
  }

  flush();

  return ranges;
}

function track(root: HTMLElement, initial: typeof args.Type) {
  const panel = root.querySelector<HTMLElement>(".viewer-body");

  const prefix = root.closest(".file-view") ? "workspace" : "preview";

  const clear = () => {
    CSS.highlights?.delete(prefix + "-match");
    CSS.highlights?.delete(prefix + "-current");
  };

  let criteria = initial;
  let hits: Range[] = [];

  const refresh = (next: typeof args.Type, changed = false) => {
    const output = root.querySelector("output");

    if (!output || !panel) {
      clear();
      criteria = next;
      hits = [];

      return;
    }

    if (changed || criteria.query !== next.query)
      hits = next.query ? matches(panel, next.query) : [];
    criteria = next;
    clear();
    const length = hits.length;

    if (!length) {
      output.textContent = next.query ? "No matches" : "";

      return;
    }

    const position = ((next.index % length) + length) % length;
    const current = hits[position];
    output.textContent =
      position + 1 + " of " + length + (length === limit ? "+" : "");

    if (CSS.highlights) {
      CSS.highlights.set(prefix + "-match", new Highlight(...hits));
      CSS.highlights.set(prefix + "-current", new Highlight(current));
    }

    const item = current.startContainer.parentElement;
    const inner = item?.closest("pre,.md-grid");

    if (inner) {
      const match = current.getBoundingClientRect();
      const bounds = inner.getBoundingClientRect();

      if (match.left < bounds.left || match.right > bounds.right)
        inner.scrollLeft += match.left - bounds.left - inner.clientWidth / 3;

      if (match.top < bounds.top || match.bottom > bounds.bottom)
        inner.scrollTop += match.top - bounds.top - inner.clientHeight / 2;
    }

    const match = current.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();

    if (match.top < bounds.top || match.bottom > bounds.bottom)
      panel.scrollTop += match.top - bounds.top - panel.clientHeight / 2;

    if (match.left < bounds.left || match.right > bounds.right)
      panel.scrollLeft += match.left - bounds.left - panel.clientWidth / 3;
  };

  const observer = new MutationObserver(() => refresh(criteria, true));

  if (panel)
    observer.observe(panel, {
      subtree: true,
      characterData: true,
      childList: true,
    });
  refresh(initial, true);

  return {
    refresh,
    dispose: () => {
      observer.disconnect();
      clear();
    },
  };
}

export const finder = Mount.make(
  "ViewerSearch",
  { args },
  (root: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      const controller = yield* Effect.acquireRelease(
        Effect.sync(() => track(root, initial)),
        (c) => Effect.sync(() => c.dispose()),
      );

      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => controller.refresh(next)),
      );

      return Component.noop;
    }),
);
