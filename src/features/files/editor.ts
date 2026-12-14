import type { FileLocation } from "../viewer/state.ts";
import { search, searchKeymap } from "@codemirror/search";
import { editorTheme } from "../appearance/editor.ts";
import {
  EditorView,
  lineNumbers,
  keymap,
  highlightActiveLine,
} from "@codemirror/view";
import { EditorState, Compartment } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";

const access = new Compartment();

const permissions = (locked: boolean) => [
  EditorState.readOnly.of(locked),
  EditorView.editable.of(!locked),
];

export function setLocked(view: EditorView, locked: boolean) {
  if (view.state.readOnly !== locked)
    view.dispatch({ effects: access.reconfigure(permissions(locked)) });
}

export function reveal(view: EditorView, { from, to, column }: FileLocation) {
  const { doc } = view.state;
  const first = doc.line(Math.min(doc.lines, from));
  const last = doc.line(Math.min(doc.lines, to));
  const anchor = first.from + Math.min(first.length, Math.max(0, column - 1));
  view.dispatch({
    selection: { anchor, head: column ? anchor : last.to },
    effects: EditorView.scrollIntoView(anchor, { y: "center" }),
  });
  view.focus();
}

export function editor(
  parent: HTMLElement,
  path: string,
  text: string,
  locked: boolean,
  change: (source: string) => void,
  save: (source: string) => void,
  select: (selection: { source: string; location: string } | null) => void,
) {
  return new EditorView({
    parent,
    doc: text,
    extensions: [
      EditorView.contentAttributes.of({
        "aria-label": "Edit " + path,
        spellcheck: "false",
        "aria-multiline": "true",
      }),
      access.of(permissions(locked)),
      lineNumbers(),
      highlightActiveLine(),
      history(),
      search({ top: true }),
      keymap.of([
        {
          key: "Mod-s",
          run: (view) => {
            if (!view.state.readOnly) save(view.state.doc.toString());

            return true;
          },
        },
        ...searchKeymap,
        ...historyKeymap,
        ...defaultKeymap,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) change(update.state.doc.toString());

        if (!update.selectionSet && !update.docChanged) return;

        const {
          doc,
          selection: { main },
        } = update.state;

        if (main.empty) return select(null);

        const first = doc.lineAt(main.from),
          last = doc.lineAt(main.to - 1);

        select({
          location:
            path +
            ":" +
            first.number +
            (first.number === last.number ? "" : "-" + last.number),
          source: doc.sliceString(first.from, last.to),
        });
      }),
      editorTheme(),
    ],
  });
}
