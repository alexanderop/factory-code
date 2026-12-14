import { tokens } from "../markdown/syntax.ts";
import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";

const styles = new Map([
  ["StrongEmphasis", "strong"],
  ["Emphasis", "em"],
  ["Strikethrough", "strike"],
  ["InlineCode", "inline"],
  ["CodeInfo", "language"],
  ["Link", "link"],
  ["URL", "url"],
  ["ATXHeading1", "h1"],
  ["ATXHeading2", "h2"],
  ["ATXHeading3", "h3"],
  ["ATXHeading4", "h3"],
  ["ATXHeading5", "h3"],
  ["ATXHeading6", "h3"],
  ["SetextHeading1", "h1"],
  ["SetextHeading2", "h2"],
]);

const marks = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "CodeMark",
  "HeaderMark",
  "LinkMark",
]);

function render(view: EditorView) {
  const { state } = view;
  const { doc } = state;
  const focus = state.selection.main;

  const active = (start: number, end: number) =>
    view.hasFocus &&
    (focus.empty
      ? focus.head > start && focus.head < end
      : focus.to > start && focus.from < end);

  const ranges: Range<Decoration>[] = [];
  const tree = syntaxTree(state);

  for (const area of view.visibleRanges) {
    tree.iterate({
      from: area.from,
      to: area.to,
      enter(node) {
        const { from, to, name } = node;

        if (from === to) return;

        const mark = (cls: string) =>
          ranges.push(Decoration.mark({ class: "md-" + cls }).range(from, to));

        const parent = node.node.parent;
        const raw = parent && active(parent.from, parent.to);
        const style = styles.get(name);

        if (
          name === "FencedCode" ||
          name === "CodeBlock" ||
          name === "Blockquote"
        ) {
          if (name === "FencedCode" && to - from < 24000) {
            const source = doc.sliceString(from, to);
            const header = /^(?:`{3,}|~{3,})([\w+#-]+)[^\n]*\n/.exec(source);

            if (header) {
              const offset = from + header[0].length;

              const code = source
                .slice(header[0].length)
                .replace(/\n(?:`{3,}|~{3,})\s*$/, "");

              for (const span of tokens(code, header[1]))
                ranges.push(
                  Decoration.mark({ class: span.style }).range(
                    offset + span.from,
                    offset + span.to,
                  ),
                );
            }
          }

          const stop = doc.lineAt(Math.min(area.to, to)).number;

          for (
            let i = doc.lineAt(Math.max(area.from, from)).number;
            i <= stop;
            i++
          ) {
            ranges.push(
              Decoration.line({
                class: name === "Blockquote" ? "md-quote" : "md-code",
              }).range(doc.line(i).from),
            );
          }
        } else if (name === "HorizontalRule")
          mark(active(from, to) ? "source" : "rule");
        else if (name === "QuoteMark")
          mark(active(from - 1, to + 1) ? "source" : "concealed");
        else if (name === "ListMark") {
          const item = doc.sliceString(from, to);

          const task = /^\s+\[[ xX]\]\s/.test(
            doc.sliceString(to, Math.min(doc.length, to + 7)),
          );

          mark(
            active(from - 1, to + 1) || item.length > 1
              ? "source"
              : task
                ? "concealed"
                : "bullet",
          );
        } else if (name === "TaskMarker") {
          const done = doc.sliceString(from, to) !== "[ ]";
          ranges.push(
            Decoration.mark({
              class: done ? "md-checked" : "md-unchecked",
              attributes: {
                "data-task-marker": String(from),
                role: "checkbox",
                "aria-checked": String(done),
                "aria-label": "Draft task",
              },
            }).range(from, to),
          );
        } else if (marks.has(name)) {
          const block = parent?.name === "FencedCode";
          mark(
            (block ? active(from - 1, to + 1) : raw) ? "source" : "concealed",
          );
        } else if (
          (name === "URL" || name === "LinkTitle") &&
          parent?.name === "Link" &&
          !raw
        )
          mark("concealed");
        else if (style) mark(style);
      },
    });
  }

  return Decoration.set(ranges, true);
}

export const liveMarkdown = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = render(view);
    }
    update(change: ViewUpdate) {
      if (
        change.docChanged ||
        change.viewportChanged ||
        change.selectionSet ||
        change.focusChanged ||
        syntaxTree(change.startState) !== syntaxTree(change.state)
      )
        this.decorations = render(change.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
