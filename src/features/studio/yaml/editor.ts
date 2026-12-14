import { editorTheme } from "../../appearance/editor.ts";
import {
  EditorView,
  lineNumbers,
  keymap,
  showPanel,
  highlightActiveLine,
  highlightActiveLineGutter,
} from "@codemirror/view";
import { startCompletion } from "@codemirror/autocomplete";
import { EditorState, Compartment } from "@codemirror/state";
import {
  syntaxHighlighting,
  HighlightStyle,
  indentUnit,
  foldGutter,
} from "@codemirror/language";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { yaml } from "@codemirror/lang-yaml";
import { tags } from "@lezer/highlight";
import { factoryLanguage, showFieldHelp } from "./extension.ts";
import type { EditorArgs } from "./mount.ts";

const highlight = HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--syntax-key)" },
  { tag: tags.content, color: "var(--teal)" },
  { tag: tags.string, color: "var(--syntax-string)" },
  { tag: tags.separator, color: "var(--dim)" },
  {
    tag: [tags.punctuation, tags.brace, tags.squareBracket],
    color: "var(--dim)",
  },
  {
    tag: [tags.meta, tags.typeName, tags.labelName, tags.keyword],
    color: "var(--syntax-keyword)",
  },
  {
    tag: [tags.attributeValue, tags.special(tags.string)],
    color: "var(--syntax-string)",
  },
  { tag: tags.comment, color: "var(--quiet)", fontStyle: "italic" },
]);

function shortcuts(view: EditorView) {
  const dom = document.createElement("div");
  dom.className = "yaml-tools";

  function button(
    label: string,
    shortcut: string,
    run: (view: EditorView) => boolean,
  ) {
    const control = document.createElement("button");
    const keys = document.createElement("kbd");
    keys.textContent = shortcut;
    control.type = "button";
    control.append(label, keys);
    control.onclick = () => {
      view.focus();
      run(view);
    };

    dom.append(control);
  }

  button("Suggestions", "Ctrl Space", startCompletion);
  button("Field help", "F1", showFieldHelp);
  const position = document.createElement("span");
  dom.append(position);

  function update() {
    const pos = view.state.selection.main.head;
    const line = view.state.doc.lineAt(pos);
    position.textContent =
      "Ln " + line.number + ", Col " + (pos - line.from + 1);
  }

  update();

  return { dom, update };
}

export function createEditor(
  parent: HTMLElement,
  initial: EditorArgs,
  send: (source: string) => void,
) {
  let workers = initial.workers;
  const lock = new Compartment();

  const readOnly = (busy: boolean) => [
    EditorState.readOnly.of(busy),
    EditorView.editable.of(!busy),
  ];

  // The model echoes each edit. Only replace the document on an external change.
  let previous = initial.source;
  let writing = false;

  const view = new EditorView({
    parent,
    doc: initial.source,
    extensions: [
      EditorView.contentAttributes.of({
        "aria-label": "Factory YAML",
        spellcheck: "false",
        autocorrect: "off",
        "aria-multiline": "true",
      }),
      lock.of(readOnly(initial.busy)),
      lineNumbers(),
      foldGutter(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      EditorView.lineWrapping,
      yaml(),
      factoryLanguage(() => workers),
      syntaxHighlighting(highlight),
      indentUnit.of("  "),
      history(),
      keymap.of([...historyKeymap, ...defaultKeymap]),
      showPanel.of(shortcuts),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !writing) send(update.state.doc.toString());
      }),
      editorTheme(),
    ],
  });

  return {
    update({ source, busy, workers: next }: EditorArgs) {
      workers = next;

      if (busy !== view.state.readOnly)
        view.dispatch({ effects: lock.reconfigure(readOnly(busy)) });

      if (source === previous) return;
      previous = source;

      if (source === view.state.doc.toString()) return;
      writing = true;

      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: source },
        });
      } finally {
        writing = false;
      }
    },
    destroy: () => view.destroy(),
  };
}
