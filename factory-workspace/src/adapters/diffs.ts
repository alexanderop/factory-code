import { Effect, Schema } from "effect";
import { DiffPreferences, defaultDiffs } from "../features/git/state.ts";
import { SaveDiffs } from "../app/ports.ts";
import { Msg } from "../app/model.ts";

const key = "factory-code.diffs.v1";
const decode = Schema.decodeSync(Schema.fromJsonString(DiffPreferences));

export function diffSettings() {
  try {
    return decode(localStorage.getItem(key) ?? "");
  } catch {
    return defaultDiffs;
  }
}

export const saveDiffLayer = SaveDiffs.toLayer(
  Effect.succeed(({ options }) =>
    Effect.sync(() => {
      try {
        localStorage.setItem(key, JSON.stringify(options));

        return Msg.DiffsSaved({ error: "" });
      } catch {
        return Msg.DiffsSaved({
          error:
            "Diff settings will reset after reload. Browser storage is unavailable.",
        });
      }
    }),
  ),
);

function selectedLines() {
  const selection = window.getSelection();

  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);

  const start =
    range.startContainer.parentElement?.closest<HTMLElement>(".patch-row");

  const end =
    range.endContainer.parentElement?.closest<HTMLElement>(".patch-row");

  const patch = start?.closest<HTMLElement>("[data-review-file]");
  const path = patch?.dataset.reviewFile;

  if (!path || !patch || !start || !end || !patch.contains(end)) return null;
  const side = start.dataset.side;
  const removed = side === "left" || (side === "both" && !start.dataset.after);
  const field = removed ? "before" : "after";

  const rows = Array.from(
    patch.querySelectorAll<HTMLElement>(".patch-row"),
  ).filter(
    (row) =>
      row.dataset.side === side &&
      row.dataset[field] &&
      range.intersectsNode(row),
  );

  const first = rows[0]?.dataset[field],
    last = rows.at(-1)?.dataset[field];

  if (!first || !last || Number(last) - Number(first) + 1 !== rows.length)
    return null;

  return {
    kind: "diff" as const,
    start: Number(first),
    end: Number(last),
    removed,
    path,
    location:
      path +
      ":" +
      first +
      (first !== last ? "-" + last : "") +
      (removed ? " (removed)" : ""),
    source: rows
      .map((row) => row.querySelector(".line-text")?.textContent)
      .join("\n"),
  };
}

export function diffEvents(emit: (message: Msg) => void) {
  function find(e: KeyboardEvent) {
    if (
      e.isComposing ||
      e.defaultPrevented ||
      !document.querySelector(".diff,.pr-code") ||
      document.querySelector('[role="dialog"]') ||
      (e.target instanceof Element && e.target.closest(".shell-screen"))
    )
      return;

    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "f" &&
      !e.altKey &&
      !e.shiftKey
    ) {
      e.preventDefault();

      const input =
        document.querySelector<HTMLInputElement>(".diff-search input");

      if (input) {
        input.focus();
        input.select();
      } else emit(Msg.FindDiff({ open: true }));
    } else if (e.key === "Escape" && document.querySelector(".diff-search")) {
      e.preventDefault();
      emit(Msg.FindDiff({ open: false }));
    }
  }

  function review(e: Event) {
    if (
      !(e.target instanceof Element) ||
      !e.target.closest(".diff,.pr-code") ||
      e.target.closest(".diff-tools")
    )
      return;
    emit(Msg.ReviewSelection({ selection: selectedLines() }));
  }

  window.addEventListener("keydown", find, true);
  window.addEventListener("pointerup", review);
  window.addEventListener("keyup", review);

  return () => {
    window.removeEventListener("keydown", find, true);
    window.removeEventListener("pointerup", review);
    window.removeEventListener("keyup", review);
  };
}
