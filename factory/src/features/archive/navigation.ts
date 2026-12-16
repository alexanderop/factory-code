export function navigation(node: HTMLElement, signal: AbortSignal) {
  const entries = () =>
    Array.from(node.querySelectorAll<HTMLButtonElement>("[data-member]"));

  function restore(path: string) {
    const members = entries();

    const target =
      members.find((b) => b.dataset.member === path) ??
      members[0] ??
      node.querySelector<HTMLElement>(".archive-parent:enabled");

    target?.focus();
  }

  node.addEventListener(
    "keydown",
    (event) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !(event.target instanceof HTMLElement)
      )
        return;

      if (event.target instanceof HTMLInputElement) return;
      const { key } = event;

      if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === "a") {
        const root = node.querySelector(".archive-entries,.viewer-body pre");

        if (root) {
          event.preventDefault();
          const range = document.createRange();
          range.selectNodeContents(root);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
        }

        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;

      if (key === "ArrowLeft" || key === "Backspace") {
        const button = node.querySelector<HTMLButtonElement>(
          ".archive-back,.archive-parent:enabled",
        );

        if (button) {
          event.preventDefault();
          button.click();
        }

        return;
      }

      if (!event.target.matches("[data-member],.archive-parent")) return;
      const buttons = entries();
      const i = buttons.findIndex((b) => b === event.target);

      if (key === "ArrowRight" && i >= 0) {
        event.preventDefault();
        buttons[i].click();

        return;
      }

      const next = new Map([
        ["Home", 0],
        ["End", buttons.length - 1],
        ["ArrowDown", i + 1],
        ["ArrowUp", i - 1],
      ]).get(key);

      if (next === undefined) return;

      event.preventDefault();
      buttons[Math.max(0, Math.min(next, buttons.length - 1))]?.focus();
    },
    { signal },
  );

  return restore;
}
