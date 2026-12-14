// Route keys within the open picker before global thread navigation.
export function pickerKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.altKey) return false;
  const mod = e.metaKey || e.ctrlKey;

  const picker = document.querySelector<HTMLElement>(
    ".model-picker,.effort-picker",
  );

  if (mod && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
    const panel = picker ?? document.querySelector(".palette");

    if (!panel) return false;

    const items = panel.querySelectorAll<HTMLButtonElement>(
      ".model-choice,.command-item",
    );

    if (!e.repeat) items[Number(e.code.slice(-1)) - 1]?.click();

    return true;
  }

  if (
    !picker ||
    !(e.target instanceof HTMLElement) ||
    !picker.contains(e.target)
  )
    return false;
  const target = e.target;
  const up = e.key === "ArrowUp";
  const down = e.key === "ArrowDown";

  const filters = Array.from(
    picker.querySelectorAll<HTMLButtonElement>(".model-providers button"),
  );

  const active = filters.findIndex(
    (b) => b.getAttribute("aria-pressed") === "true",
  );

  const search = picker.querySelector<HTMLInputElement>("input");

  if (mod && e.shiftKey && (up || down) && filters.length) {
    filters[
      (active + filters.length + (up ? -1 : 1)) % filters.length
    ]?.click();
    search?.focus();

    return true;
  }

  if (mod) return false;

  if (target.closest(".model-providers")) {
    if (e.key === "ArrowRight") {
      search?.focus();

      return true;
    }

    if (up || down) {
      const i = filters.findIndex((item) => item === target);
      filters[(i + filters.length + (up ? -1 : 1)) % filters.length]?.focus();

      return true;
    }

    return false;
  }

  if (target instanceof HTMLSelectElement) {
    if (e.key !== "ArrowLeft") return false;
    target
      .closest(".model-row")
      ?.querySelector<HTMLButtonElement>(".model-choice")
      ?.focus();

    return true;
  }

  const list = Array.from(
    picker.querySelectorAll<HTMLButtonElement>(
      ".model-choice:enabled,.command-item:enabled",
    ),
  );

  const i = list.findIndex((item) => item === target);

  if (target !== search && i < 0) return false;

  if (
    (e.key === "ArrowLeft" && (target !== search || !search?.value)) ||
    (target === search && e.shiftKey && e.key === "Tab")
  ) {
    filters[active]?.focus();

    return active >= 0;
  }

  if (e.key === "ArrowRight" && i >= 0) {
    const select = target.closest(".model-row")?.querySelector("select");
    select?.focus();

    return !!select;
  }

  if (e.key === "Enter" && target === search) {
    list[0]?.click();

    return true;
  }

  if (!up && !down) return false;

  if (up && i === 0 && search) search.focus();
  else
    list[
      down ? (i + 1) % list.length : i < 1 ? list.length - 1 : i - 1
    ]?.focus();

  return true;
}
