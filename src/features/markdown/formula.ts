import katex from "katex";
import "katex/dist/katex.min.css";

export function render(
  node: HTMLElement,
  source: string,
  displayMode: boolean,
) {
  katex.render(source, node, {
    displayMode,
    trust: false,
    throwOnError: true,
    maxSize: 20,
    maxExpand: 500,
    strict: "error",
  });
}
