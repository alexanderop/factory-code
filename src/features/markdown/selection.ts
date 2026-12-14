function container(node: Node) {
  return node instanceof Element ? node : node.parentElement;
}

// KaTeX exposes both MathML and visual glyphs. Treat a selected equation as
// one piece of source when copying a passage or quoting it in another turn.
export function formulaSelection(selection: Selection | null) {
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const common = container(range.commonAncestorContainer);

  if (!common?.closest(".markdown")) return;
  const single = common.closest<HTMLElement>("[data-tex]");

  if (single) return single.dataset.tex;

  if (!common.querySelector("[data-tex]")) return;
  const fragment = range.cloneContents();
  const formulas = fragment.querySelectorAll<HTMLElement>("[data-tex]");

  if (!formulas.length) return;

  for (const formula of formulas)
    formula.replaceWith(formula.dataset.tex ?? "");

  for (const bar of fragment.querySelectorAll(".md-bar")) bar.remove();

  for (const block of fragment.querySelectorAll(
    "br,p,li,blockquote,pre,tr,h1,h2,h3,h4,h5,h6",
  ))
    block.after("\n");

  for (const cell of fragment.querySelectorAll("td + td,th + th"))
    cell.before("\t");

  return fragment.textContent?.replace(/\n+$/, "");
}

export function copyFormula(event: ClipboardEvent) {
  if (event.defaultPrevented || !event.clipboardData) return;
  const text = formulaSelection(window.getSelection());

  if (!text) return;
  event.preventDefault();
  event.clipboardData.setData("text/plain", text);
}
