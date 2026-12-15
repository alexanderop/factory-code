import { editorTheme } from "../appearance/editor.ts";
import { triggerAt } from "../context/state.ts";
import { referenceChips, threadTitles } from "./references.ts";
import { snapshots } from "./bridge.ts";
import { Compartment, EditorState } from "@codemirror/state";
import {
  history,
  historyField,
  historyKeymap,
  selectAll,
} from "@codemirror/commands";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { indentUnit } from "@codemirror/language";
import { Decoration, WidgetType, EditorView, keymap } from "@codemirror/view";
import { Msg, set } from "../../app/model.ts";
import { nest, newline, wrapSelection } from "./editing.ts";
import { liveMarkdown } from "./format.ts";
import type { PromptArgs } from "./mount.ts";
import "./composer.css";

// Keep undo steps in this tab, separate from persisted draft text and other threads.
class Suggestion extends WidgetType {
  readonly value: string;
  constructor(value: string) {
    super();
    this.value = value;
  }
  toDOM() {
    const node = document.createElement("span");
    node.className = "inline-suggestion";
    node.setAttribute("aria-label", "Tab to complete");
    node.textContent = this.value + " ⇥";

    return node;
  }
}

const historyFields = { history: historyField };
const saved = new Map<string, { text: string; snapshot: unknown }>();

export function createPrompt(
  parent: HTMLElement,
  initial: PromptArgs,
  send: (msg: Msg) => void,
) {
  const settings = new Compartment();
  let current = initial;
  let external = false;
  let leaveTab = false;

  const config = ({
    locked,
    queue,
    hint,
    titles,
    suggestion,
    text,
  }: PromptArgs) => [
    EditorView.decorations.compute(["doc", "selection"], (state) =>
      suggestion &&
      !locked &&
      state.selection.main.empty &&
      state.selection.main.head === text.length &&
      state.doc.toString() === text
        ? Decoration.set([
            Decoration.widget({
              widget: new Suggestion(suggestion),
              side: 1,
            }).range(text.length),
          ])
        : Decoration.none,
    ),
    threadTitles.of(titles),
    EditorState.readOnly.of(locked),
    EditorView.editable.of(!locked),
    EditorView.contentAttributes.of({
      "aria-label": queue ? "Queued message" : "Message",
      "aria-multiline": "true",
      "aria-placeholder": hint,
      "aria-disabled": String(locked),
      class: queue ? "queue-input" : "message-input",
      spellcheck: "true",
    }),
  ];

  function keydown(event: KeyboardEvent, view: EditorView) {
    if (
      event.isComposing ||
      event.keyCode === 229 ||
      view.composing ||
      view.state.readOnly
    )
      return false;
    const { key, shiftKey, ctrlKey, metaKey, altKey } = event;
    const { state } = view;
    const { main } = state.selection;
    const escape = leaveTab;
    leaveTab = key === "Escape";

    if (key === "Enter") {
      if (event.repeat && !shiftKey && !altKey && !current.queue) return true;

      if (altKey) return newline(view, true);

      if (
        (metaKey || ctrlKey) &&
        !shiftKey &&
        current.queueing &&
        !current.queue
      ) {
        send(Msg.Enqueue({ mode: "opposite" }));

        return true;
      }

      if (
        (metaKey || ctrlKey) &&
        !shiftKey &&
        !current.queue &&
        !current.queueing
      ) {
        send(Msg.Submit({ background: true }));

        return true;
      }

      if (!newline(view, shiftKey || current.queue))
        send(
          current.queueing
            ? Msg.Enqueue({})
            : Msg.Submit({ background: false }),
        );

      return true;
    }

    if (!current.queue) {
      if (
        (metaKey || ctrlKey) &&
        !altKey &&
        !shiftKey &&
        event.code === "KeyS"
      ) {
        if (!event.repeat) send(Msg.StashPrompt());

        return true;
      }

      if (altKey && key === "ArrowUp" && !main.to) {
        send(Msg.EditQueued({ item: "" }));

        return true;
      }

      if (
        main.empty &&
        !altKey &&
        !metaKey &&
        !ctrlKey &&
        !shiftKey &&
        ((key === "ArrowUp" && (!state.doc.length || current.recalling)) ||
          (key === "ArrowDown" && current.recalling))
      ) {
        const older = key === "ArrowUp";
        const edge = older ? 0 : state.doc.length;

        if (main.head !== edge) {
          // A soft wrap has two visual positions at the same offset. Favor
          // normal arrow movement at that boundary, in either direction.
          const side = older ? 1 : -1;
          const caret = view.coordsAtPos(main.head, side);
          const limit = view.coordsAtPos(edge, side);

          if (
            !caret ||
            !limit ||
            caret.bottom <= limit.top ||
            caret.top >= limit.bottom
          )
            return false;
        }

        send(Msg.Recall({ older }));

        return true;
      }
    }

    if (
      key === "Tab" &&
      !escape &&
      !shiftKey &&
      !altKey &&
      !ctrlKey &&
      !metaKey &&
      main.empty &&
      main.head === state.doc.length &&
      current.text === state.doc.toString() &&
      current.suggestion
    ) {
      view.dispatch({
        changes: { from: main.head, insert: current.suggestion },
        selection: { anchor: main.head + current.suggestion.length },
        userEvent: "input.complete",
      });

      return true;
    }

    if (key === "Tab" && !escape && !altKey && !ctrlKey && !metaKey)
      return nest(view, shiftKey);

    return false;
  }

  const extensions = [
    settings.of(config(current)),
    markdownLanguage,
    liveMarkdown,
    referenceChips,
    EditorView.lineWrapping,
    indentUnit.of("  "),
    history(),
    EditorView.domEventHandlers({
      keydown,
      mousedown(e, view) {
        if (view.state.readOnly || !(e.target instanceof HTMLElement))
          return false;
        const marker = e.target.closest<HTMLElement>("[data-task-marker]");

        if (!marker) return false;
        const at = Number(marker.dataset.taskMarker);
        const old = view.state.sliceDoc(at, at + 3);

        if (!/^\[[ xX]\]$/.test(old)) return false;
        view.dispatch({
          changes: {
            from: at + 1,
            to: at + 2,
            insert: old === "[ ]" ? "x" : " ",
          },
          userEvent: "input",
        });
        e.preventDefault();

        return true;
      },
    }),
    EditorView.inputHandler.of((view, from, to, text) => {
      const range = view.state.selection.main;

      return (
        !view.composing &&
        from === range.from &&
        to === range.to &&
        wrapSelection(view, text)
      );
    }),
    keymap.of([{ key: "Mod-a", run: selectAll }, ...historyKeymap]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged || update.selectionSet) measure(update.view);

      if (update.docChanged && !external) {
        send(
          set(
            initial.queue ? "queueText" : "draft",
            update.state.doc.toString(),
          ),
        );
        const host = parent.closest<HTMLElement>("[data-context-owner]");
        const owner = host?.dataset.contextOwner;

        if (owner)
          send(
            Msg.FindContext({
              trigger: triggerAt(
                owner,
                update.state.doc.toString(),
                update.state.selection.main.head,
              ),
            }),
          );
      } else if (
        update.selectionSet &&
        !external &&
        parent.parentElement?.querySelector(".context-menu")
      )
        send(Msg.FindContext({ trigger: null }));
    }),
  ];

  function measure(view: EditorView) {
    const { from, to } = view.state.selection.main;
    view.contentDOM.dataset.unselected = String(
      view.state.doc.length - (to - from),
    );
  }

  function fresh(doc: string) {
    return EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [...extensions, editorTheme()],
    });
  }

  const prior = saved.get(initial.id);
  saved.delete(initial.id);

  const state =
    prior?.text === initial.text
      ? EditorState.fromJSON(
          prior.snapshot,
          { extensions: [...extensions, editorTheme()] },
          historyFields,
        )
      : fresh(initial.text);

  const view = new EditorView({ parent, state });
  measure(view);

  snapshots.set(view.contentDOM, {
    id: initial.id,
    read: () => view.state.doc.toString(),
    selection: () => view.state.selection.main,
    point: (x, y) => view.posAtCoords({ x, y }),
    insert: (from, to, insert) => {
      if (view.state.readOnly) return;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
        scrollIntoView: true,
        userEvent: "input.complete",
      });
      view.focus();
    },
  });

  if (!initial.locked && !parent.closest("[inert]")) view.focus();

  return {
    update(next: PromptArgs) {
      const previous = current;
      current = next;

      if (
        next.text !== previous.text &&
        next.text !== view.state.doc.toString()
      ) {
        external = true;

        try {
          if (!next.text || next.recalling || previous.recalling) {
            view.setState(fresh(next.text));

            if (next.recalling) view.dispatch({ scrollIntoView: true });
            measure(view);
          } else {
            view.dispatch({
              changes: {
                from: 0,
                to: view.state.doc.length,
                insert: next.text,
              },
              selection: { anchor: next.text.length },
              scrollIntoView: true,
            });
          }
        } finally {
          external = false;
        }
      }

      if (
        next.locked !== view.state.readOnly ||
        next.hint !== previous.hint ||
        next.suggestion !== previous.suggestion ||
        JSON.stringify(next.titles) !== JSON.stringify(previous.titles)
      )
        view.dispatch({ effects: settings.reconfigure(config(next)) });
    },
    destroy() {
      snapshots.delete(view.contentDOM);
      const text = view.state.doc.toString();

      if (text && !current.queue) {
        saved.set(initial.id, {
          text,
          snapshot: view.state.toJSON(historyFields),
        });

        if (saved.size > 12) saved.delete(saved.keys().next().value ?? "");
      }

      view.destroy();
    },
  };
}
