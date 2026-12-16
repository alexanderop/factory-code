interface Piece {
  node: Text;
  start: number;
  end: number;
  offset: number;
}

export interface Passage {
  text: string;
  range: (start: number, end: number) => Range;
}

function section(text: string, pieces: Piece[], offset: number): Passage {
  return {
    text,
    range(start, end) {
      const first = pieces.find((p) => p.end > offset + start) ?? pieces[0];
      const last = pieces.findLast((p) => p.start < offset + end) ?? first;
      const range = document.createRange();
      range.setStart(
        first.node,
        first.offset + Math.max(0, offset + start - first.start),
      );
      range.setEnd(
        last.node,
        last.offset + Math.min(last.end, offset + end) - last.start,
      );

      return range;
    },
  };
}

// Map spoken text to the original DOM, including words split by inline
// formatting. Keep the user's selection and the renderer's text nodes intact.
export function passages(root: HTMLElement, selection?: Range) {
  const segments = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const result: Passage[] = [];
  let block: Element | null = null;
  let pieces: Piece[] = [];
  let text = "";

  function flush() {
    for (const { segment, index } of segments.segment(text)) {
      let start = 0;

      while (start < segment.length) {
        let end = Math.min(start + 240, segment.length);

        if (end < segment.length) {
          const breakAt = segment.lastIndexOf(" ", end);

          if (breakAt > start) end = breakAt + 1;
          else if (/[\uD800-\uDBFF]/.test(segment[end - 1])) end--;
        }

        const value = segment.slice(start, end);

        if (value.trim()) result.push(section(value, pieces, index + start));
        start = end;
      }
    }

    text = "";
    pieces = [];
  }

  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof HTMLBRElement) flush();

    if (
      !(node instanceof Text) ||
      !node.parentElement ||
      (selection && !selection.intersectsNode(node))
    )
      continue;
    const parent = node.parentElement;

    if (
      parent.closest(
        "pre,.md-bar,.md-media,.md-image,.md-math,.md-diagram,sup,[hidden]",
      )
    )
      continue;
    const group = parent.closest("p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote");

    if (block !== group) flush();
    block = group;

    const offset =
      selection?.startContainer === node ? selection.startOffset : 0;

    const end =
      selection?.endContainer === node ? selection.endOffset : node.length;

    if (end <= offset) continue;
    const start = text.length;
    text += node.data.slice(offset, end);
    pieces.push({ node, start, end: text.length, offset });
  }

  flush();

  return result;
}
