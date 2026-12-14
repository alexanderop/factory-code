import { Facet } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import {
  references,
  referenceText,
  chipLabel,
  type Reference,
} from "../../../shared/context.ts";

export const threadTitles = Facet.define<Readonly<Record<string, string>>>();

class Chip extends WidgetType {
  readonly ref: Reference;
  readonly label: string;
  constructor(ref: Reference, label: string) {
    super();
    this.ref = ref;
    this.label = label;
  }
  override eq(other: Chip) {
    return (
      this.label === other.label &&
      this.ref.kind === other.ref.kind &&
      this.ref.value === other.ref.value
    );
  }
  toDOM(view: EditorView) {
    const el = view.dom.ownerDocument.createElement("button");
    el.type = "button";
    el.className = "context-chip";
    el.textContent = this.label;
    el.dataset.contextRef = referenceText(this.ref);
    el.title = this.ref.value;

    return el;
  }
}

const chips = Facet.define<ReturnType<typeof Decoration.set>>();

export const referenceChips = [
  chips.compute(["doc", threadTitles], (state) => {
    const names = state.facet(threadTitles)[0];

    return Decoration.set(
      references(state.doc.toString()).map(({ ref, from, to }) =>
        Decoration.replace({
          widget: new Chip(
            ref,
            chipLabel(
              ref,
              ref.kind === "thread" ? names?.[ref.value] : undefined,
            ),
          ),
        }).range(from, to),
      ),
    );
  }),
  EditorView.decorations.compute([chips], (state) => state.facet(chips)[0]),
  EditorView.atomicRanges.of((view) => view.state.facet(chips)[0]),
];
