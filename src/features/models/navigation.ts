// Route keys within the open picker before global thread navigation.
export function pickerKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.altKey) return false;
  const mod = e.metaKey || e.ctrlKey;

  const picker = document.querySelector<HTMLElement>(
    ".model-picker,.effort-picker,.permission-picker",
  );

  if (mod && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
    const panel = picker ?? document.querySelector(".palette");

    if (!panel) return false;

    const items = panel.querySelectorAll<HTMLButtonElement>(
      ".model-choice:enabled,.command-item:enabled,.project-option .picker-row:enabled",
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

  const rail = Array.from(
    picker.querySelectorAll<HTMLButtonElement>(
      ".model-providers button[aria-pressed]",
    ),
  );

  const active = rail.findIndex(
    (b) => b.getAttribute("aria-pressed") === "true",
  );

  const search = picker.querySelector<HTMLInputElement>(".model-heading input");

  const levels = Array.from(
    picker.querySelectorAll<HTMLButtonElement>(".effort-option:enabled"),
  );

  const choices = Array.from(
    picker.querySelectorAll<HTMLButtonElement>(
      ".model-choice:enabled,.command-item:enabled,.permission-row:enabled",
    ),
  );

  const step = (items: HTMLButtonElement[], index: number) => {
    items[(index + items.length + (up ? -1 : 1)) % items.length]?.focus();
  };

  if (mod && e.shiftKey && (up || down) && rail.length) {
    rail[(active + rail.length + (up ? -1 : 1)) % rail.length]?.click();

    return true;
  }

  if (mod) return false;

  if (target.closest(".model-providers")) {
    if (e.key === "ArrowRight") {
      search?.focus();

      return true;
    }

    if (up || down) {
      step(
        rail,
        rail.findIndex((row) => row === target),
      );

      return true;
    }

    return false;
  }

  if (target.closest(".effort-options")) {
    if (e.key === "ArrowLeft") {
      search?.focus();

      return true;
    }

    if (up || down) {
      step(
        levels,
        levels.findIndex((row) => row === target),
      );

      return true;
    }

    if (e.key.length === 1 && /^[a-z]$/i.test(e.key)) {
      const match = levels.find((row) =>
        row
          .getAttribute("aria-label")
          ?.toLowerCase()
          .startsWith(e.key.toLowerCase()),
      );

      match?.focus();

      return !!match;
    }

    return false;
  }

  const i = choices.findIndex((row) => row === target);

  if (target !== search && i < 0) return false;

  if (
    !search?.value &&
    (e.key === "ArrowLeft" ||
      (target === search && e.shiftKey && e.key === "Tab"))
  ) {
    rail[active]?.focus();

    return active >= 0;
  }

  if (e.key === "ArrowLeft" && i >= 0 && search) {
    search.focus();

    return true;
  }

  if (
    e.key === "ArrowRight" &&
    search &&
    (i >= 0 || search.selectionStart === search.value.length)
  ) {
    const tune = choices[i]
      ?.closest(".model-row")
      ?.querySelector<HTMLButtonElement>(".tune-model");

    if (i >= 0 && choices[i].getAttribute("aria-pressed") !== "true")
      choices[i].click();
    else if (tune && tune.getAttribute("aria-pressed") !== "true") tune.click();
    else
      (
        levels.find((row) => row.getAttribute("aria-checked") === "true") ??
        levels[0]
      )?.focus();

    return true;
  }

  if (e.key === "Enter" && (target === search || e.shiftKey)) {
    const row = choices[Math.max(0, i)];

    if (e.shiftKey)
      row
        ?.closest(".model-row")
        ?.querySelector<HTMLButtonElement>(".model-compare:enabled")
        ?.click();
    else row?.click();

    return true;
  }

  if (!up && !down) return false;

  if (up && i === 0 && search) search.focus();
  else step(choices, i < 0 && up ? 0 : i);

  return true;
}
