import { insertNewlineContinueMarkupCommand } from "@codemirror/lang-markdown";
import {
  insertNewline,
  indentLess,
  indentMore,
  isolateHistory,
} from "@codemirror/commands";
import {
  type StateCommand,
  type EditorState,
  type ChangeSpec,
  type Line,
} from "@codemirror/state";

type Target = Parameters<StateCommand>[0];

const continueList = insertNewlineContinueMarkupCommand({
  nonTightLists: false,
});

const pairs = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ["<", ">"],
  ["“", "”"],
  ["«", "»"],
  ...["'", '"', "`", "*", "_"].map((key): [string, string] => [key, key]),
]);

export function wrapSelection({ state, dispatch }: Target, key: string) {
  const close = pairs.get(key);
  const { from, to, anchor, head, empty } = state.selection.main;

  if (!close || empty || state.readOnly) return false;
  dispatch(
    state.update({
      changes: [
        { from, insert: key },
        { from: to, insert: close },
      ],
      selection: { anchor: anchor + 1, head: head + 1 },
      userEvent: "input.wrap",
      annotations: isolateHistory.of("full"),
      scrollIntoView: true,
    }),
  );

  return true;
}

function replace(
  { state, dispatch }: Target,
  from: number,
  to: number,
  insert: string,
  anchor = from + insert.length,
) {
  dispatch(
    state.update({
      changes: { from, to, insert },
      selection: { anchor },
      scrollIntoView: true,
      userEvent: "input",
    }),
  );

  return true;
}

const fence = /^( {0,3})(`{3,}|~{3,})(.*)$/;

function context(state: EditorState, line: Line) {
  let marker = "";
  let indent = "";

  for (let n = 1; n <= line.number; n++) {
    const parts = fence.exec(state.doc.line(n).text);

    if (!parts) continue;
    const [, prefix, run, rest] = parts;

    if (!marker) {
      if (run.startsWith("`") && rest.includes("`")) continue;
      marker = run;
      indent = prefix;

      if (n === line.number)
        return { marker, indent, opening: true, closing: false };
    } else if (run.startsWith(marker) && !rest.trim()) {
      if (n === line.number)
        return { marker, indent, opening: false, closing: true };
      marker = "";
    }
  }

  return marker
    ? { marker, indent, opening: false, closing: false }
    : undefined;
}

function codeEnter(
  target: Target,
  line: Line,
  block: NonNullable<ReturnType<typeof context>>,
) {
  const { doc, selection } = target.state;
  const { from, to } = selection.main;
  const next = line.number < doc.lines ? doc.line(line.number + 1) : undefined;
  const end = block.indent + block.marker;
  const closed = next?.text.trim() === block.marker;

  if (block.opening && from === line.to) {
    const insert = "\n" + block.indent;
    const tail = next ? "" : "\n" + end;

    return replace(target, from, to, insert + tail, from + insert.length);
  }

  if (block.closing && from === line.to)
    return replace(target, from, closed && next ? next.to : to, "\n");

  const previous = line.number > 1 ? doc.line(line.number - 1) : undefined;

  if (
    previous &&
    !previous.text.trim() &&
    !line.text.trim() &&
    (closed || !next)
  )
    return replace(target, previous.from, next?.to ?? line.to, end + "\n");

  const prefix = doc.sliceString(line.from, from);

  return replace(target, from, to, "\n" + (/^[ \t]*/.exec(prefix)?.[0] ?? ""));
}

// A normal Enter submits a message. The queue editor always inserts a newline.
export function newline(target: Target, soft: boolean) {
  const { state } = target;

  if (state.readOnly) return false;
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  const block = context(state, line);

  if (block) return codeEnter(target, line, block);

  if (from === line.to && /^ {0,3}(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line.text))
    return insertNewline(target);

  if (!soft) return false;

  const left = state.doc.sliceString(line.from, from);
  const quote = /^(\s*(?:>\s*)+)$/.exec(left);

  if (quote && to === line.to)
    return replace(target, line.from, to, left.slice(0, left.lastIndexOf(">")));

  if (continueList(target)) return true;

  return insertNewline(target);
}

const marker = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)/;
const quote = /^[ \t]*>/;

function listChanges(
  state: EditorState,
  start: number,
  stop: number,
  out: boolean,
) {
  const doc = state.doc;

  let first = start,
    last = stop;

  while (first > 1 && marker.test(doc.line(first - 1).text)) first--;

  while (last < doc.lines && marker.test(doc.line(last + 1).text)) last++;

  const changes: ChangeSpec[] = [];
  const base = doc.line(start).text.match(marker);

  if (!base) return changes;
  const depth = base[1].length;
  let delta = out ? -Math.min(depth, 2) : 2;

  for (let i = start - 1; i >= first; i--) {
    const above = doc.line(i).text.match(marker);

    if (!above) break;

    if (out && above[1].length < depth) {
      delta = above[1].length - depth;
      break;
    }

    if (!out && above[1].length <= depth) {
      delta = Math.max(2, above[0].length - depth);
      break;
    }
  }

  const counters = new Map<number, number>();

  for (let i = first; i <= last; i++) {
    const line = doc.line(i);
    const match = line.text.match(marker);

    if (!match) continue;
    const selected = i >= start && i <= stop;
    const [, spaces, bullet] = match;

    const prefix = !selected
      ? spaces
      : delta >= 0
        ? " ".repeat(delta) + spaces
        : spaces.slice(-delta);

    const level = prefix.length;

    for (const n of counters.keys()) if (n > level) counters.delete(n);
    let next = bullet;

    if (bullet.length > 1) {
      const previous = counters.get(level);

      const n =
        previous === undefined
          ? selected && prefix !== spaces
            ? 1
            : Number.parseInt(bullet, 10)
          : previous + 1;

      if (i >= start) next = Math.min(999999999, n) + bullet.slice(-1);
      counters.set(level, i < start ? Number.parseInt(bullet, 10) : n);
    } else counters.delete(level);

    if (prefix + next !== spaces + bullet)
      changes.push({
        from: line.from,
        to: line.from + spaces.length + bullet.length,
        insert: prefix + next,
      });
  }

  return changes;
}

export function nest(target: Target, out: boolean) {
  const { state, dispatch } = target;

  if (state.readOnly) return false;
  const { doc } = state;
  const { from, to, anchor, head } = state.selection.main;
  const line = doc.lineAt(from);
  const last = doc.lineAt(Math.max(from, to - 1)).number;
  const block = context(state, line);

  if (block && !block.opening && !block.closing) {
    if (out) indentLess(target);
    else indentMore(target);

    return true;
  }

  const lines: ChangeSpec[] = [];

  if (quote.test(line.text)) {
    for (let i = line.number; i <= last; i++) {
      const row = doc.line(i);
      const match = /^([ \t]*)> ?/.exec(row.text);

      if (!match) continue;
      lines.push({
        from: row.from + match[1].length,
        to: row.from + (out ? match[0].length : match[1].length),
        insert: out ? "" : "> ",
      });
    }
  } else if (marker.test(line.text))
    lines.push(...listChanges(state, line.number, last, out));
  else return false;

  if (lines.length) {
    const changes = state.changes(lines);

    const map = (pos: number) =>
      changes.mapPos(
        pos,
        pos === to && from !== to && doc.lineAt(pos).from === pos ? -1 : 1,
      );

    dispatch(
      state.update({
        changes,
        selection: { anchor: map(anchor), head: map(head) },
        scrollIntoView: true,
        userEvent: "input.indent",
      }),
    );
  }

  return true;
}
