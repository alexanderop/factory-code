import type { Entry, Run } from "../../../shared/contracts.ts";

function samePrompt(a: Entry, b: Entry) {
  const files = a.attachments ?? [];

  return (
    a.text === b.text &&
    files.length === (b.attachments?.length ?? 0) &&
    files.every((file, i) => file.id === b.attachments?.[i].id)
  );
}

// Keep the transcript index stable when new turns arrive during recall.
export function stepPrompt(
  run: Pick<Run, "entries" | "sideChat">,
  current: number,
  older: boolean,
) {
  const { entries } = run;
  const start = run.sideChat?.start ?? 0;

  if (current < 0 && !older) return -1;
  const step = older ? -1 : 1;
  const from = current < 0 ? entries.length : current;

  for (let i = from + step; i >= start && i < entries.length; i += step) {
    const next = entries[i];

    if (next.kind !== "request" && next.kind !== "steer") continue;

    if (!next.text && !next.attachments?.length) continue;

    if (entries[current] && samePrompt(entries[current], next)) continue;

    return i;
  }

  return older ? current : -1;
}

// A textarea has no caret coordinates. Mirror its full line so the text
// before the caret contributes to wrapping when checking the bottom edge.
export function atHistoryEdge(field: HTMLTextAreaElement, older: boolean) {
  const { selectionStart: pos, selectionEnd, value } = field;

  if (pos !== selectionEnd) return false;

  if (pos === (older ? 0 : value.length)) return true;
  const start = pos ? value.lastIndexOf("\n", pos - 1) + 1 : 0;
  const end = value.indexOf("\n", pos);

  if (older ? start > 0 : end >= 0) return false;

  const style = getComputedStyle(field);
  const doc = field.ownerDocument;
  const probe = doc.createElement("div");
  Object.assign(probe.style, {
    position: "fixed",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    font: style.font,
    letterSpacing: style.letterSpacing,
    overflowWrap: style.overflowWrap,
    lineHeight: style.lineHeight,
    width: field.clientWidth + "px",
  });

  const line = doc.createTextNode(
    value.slice(start, end < 0 ? undefined : end),
  );

  probe.append(line);
  doc.body.append(probe);

  try {
    const range = doc.createRange();
    range.setStart(line, pos - start);
    range.collapse(true);
    const rects = range.getClientRects();
    const caret = rects[older ? rects.length - 1 : 0];

    if (!caret?.height) return false;
    const bounds = probe.getBoundingClientRect();
    const middle = (caret.top + caret.bottom) / 2;

    return (
      (older ? middle - bounds.top : bounds.bottom - middle) <
      parseFloat(style.lineHeight)
    );
  } finally {
    probe.remove();
  }
}
