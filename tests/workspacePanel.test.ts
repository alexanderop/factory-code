import { expect, it } from "vitest";
import { initial } from "../src/app/model.ts";
import {
  activate,
  closeTab,
  reopenTab,
  removeTab,
  reorder,
  panelKey,
  panelOf,
} from "../src/features/workspacePanel/state.ts";
import type { Panel } from "../src/features/workspacePanel/schema.ts";

const empty: Panel = {
  open: true,
  tabs: [],
  active: null,
  width: 480,
  maximized: false,
};

it("focuses an existing tab without duplicating or moving it", () => {
  const panel = activate(activate(empty, "Diff"), "Files");
  expect(activate(panel, "Diff")).toEqual({ ...panel, active: "Diff" });
});

it("remembers closed tab positions and drops a tab from history when manually reopened", () => {
  const three = activate(activate(activate(empty, "Files"), "Browser"), "Diff");
  const closed = closeTab(closeTab(three, "Browser"), "Files");
  expect(closed.closed).toEqual([
    { tab: "Files", index: 0 },
    { tab: "Browser", index: 1 },
  ]);
  expect(activate(closed, "Browser").closed).toEqual([
    { tab: "Files", index: 0 },
  ]);
  expect(closeTab(closed, "Files")).toBe(closed);
  expect(removeTab(three, "Browser").closed).toBeUndefined();
});

it("does not restore disabled tools or leak closed tabs between threads", () => {
  const closed = closeTab(activate(empty, "Terminal"), "Terminal");
  const m = { ...initial, panels: { [panelKey(initial)]: closed } };
  expect(reopenTab(m)).toBe(m);
  expect(panelOf({ ...m, thread: "other" }).closed).toBeUndefined();
});

it("selects the next neighbor on close and returns to the launcher after the final tab", () => {
  const three = activate(activate(activate(empty, "Files"), "Browser"), "Diff");
  const moved = reorder(three, "Diff", "Browser");
  expect(moved.tabs).toEqual(["Files", "Diff", "Browser"]);
  expect(moved.active).toBe("Diff");
  const two = removeTab(moved, "Diff");
  expect(two.active).toBe("Browser");
  const one = removeTab(two, "Files");
  expect(one.active).toBe("Browser");
  expect(removeTab(one, "Browser")).toEqual(empty);
});

it("scopes layouts to the database and thread and drops unavailable tools on restore", () => {
  const first = { ...initial, thread: "first" };

  const m = {
    ...first,
    panels: { [panelKey(first)]: activate(empty, "Terminal") },
  };

  expect(panelOf(m)).toEqual(empty);
  expect(panelOf({ ...m, thread: "second" }).open).toBe(false);
  expect(panelOf({ ...m, data: { ...m.data, database: "other" } }).open).toBe(
    false,
  );
  expect(panelOf({ ...m, compact: true }).open).toBe(false);
});
