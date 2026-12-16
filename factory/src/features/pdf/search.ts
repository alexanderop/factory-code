export type Hit = { page: number; start: number; end: number };

// Offsets refer to concatenated PDF text items, so a single result can
// highlight more than one text span, including rotated glyph runs.
export function scan(text: string, query: string, page: number, limit: number) {
  const hits: Hit[] = [];

  if (!query.trim() || limit <= 0) return hits;
  const literal = query.trim().replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(literal.replace(/\s+/g, "\\s+"), "giu");

  for (const match of text.matchAll(pattern)) {
    hits.push({ page, start: match.index, end: match.index + match[0].length });

    if (hits.length === limit) break;
  }

  return hits;
}

export function paint(
  spans: readonly HTMLElement[],
  hits: readonly Hit[],
  selected: Hit | undefined,
) {
  let offset = 0;
  let index = 0;
  let active: HTMLElement | undefined;

  for (const span of spans) {
    const text = span.textContent ?? "";
    const end = offset + text.length;

    while (index < hits.length && hits[index].end <= offset) index++;

    if (hits[index]?.start < end && text) {
      const fragments: (string | HTMLElement)[] = [];
      let cursor = 0;

      for (let i = index; i < hits.length && hits[i].start < end; i++) {
        const hit = hits[i];
        const from = Math.max(0, hit.start - offset);
        const to = Math.min(text.length, hit.end - offset);
        const mark = document.createElement("mark");
        mark.textContent = text.slice(from, to);

        if (hit === selected) {
          active ??= mark;
          mark.className = "pdf-selected";
        }

        fragments.push(text.slice(cursor, from), mark);
        cursor = to;
      }

      span.replaceChildren(...fragments, text.slice(cursor));
    } else if (span.childElementCount) span.textContent = text;
    offset = end;
  }

  return active;
}
