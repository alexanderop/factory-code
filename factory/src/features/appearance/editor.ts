import { Compartment } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { currentStyle, subscribeStyle } from "./runtime.ts";

const mode = new Compartment();
const dark = EditorView.theme({}, { dark: true });
const light = EditorView.theme({}, { dark: false });

const follow = ViewPlugin.define((view) => {
  let shade = currentStyle().shade;

  const destroy = subscribeStyle((next) => {
    if (next.shade === shade) return;
    shade = next.shade;
    view.dispatch({
      effects: mode.reconfigure(shade === "dark" ? dark : light),
    });
  });

  return { destroy };
});

export function editorTheme() {
  return [mode.of(currentStyle().shade === "dark" ? dark : light), follow];
}
