import { HtmlLocator, HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { Effect } from "effect";
import { diffFiles } from "../src/features/threads/diff.ts";
import { numberLines, splitLines } from "../src/components/diffLines.ts";
import { it, expect } from "vitest";
import { Approval, Decision } from "../src/components/Approval.ts";
import { Patch } from "../src/components/Patch.ts";
import { Select, Selection } from "../src/components/Select.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

it("reports an available choice and leaves the selected value under parent control", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Select, {
      label: "Workflow",
      value: "direct",
      options: [
        { value: "direct", label: "Direct" },
        { value: "factory", label: "Factory" },
        { value: "offline", label: "Offline", disabled: true },
      ],
    });

    const picker = HtmlLocator.role("combobox", { name: "Workflow" });

    scene
      .change(picker, "offline")
      .change(picker, "unknown")
      .change(picker, "factory")
      .emitted(Selection.Changed({ value: "factory" }))
      .expect(picker)
      .toHaveValue("direct");
  }).pipe(Effect.scoped, Effect.runSync));

it("reports the decision and disables both actions while submission is pending", () =>
  Effect.gen(function* () {
    const props = { question: "Continue?", description: "Run tests" };

    const scene = yield* HtmlScene.make(Approval, {
      ...props,
      disabled: false,
    });

    scene.click(button("Reject")).emitted(Decision.Decided({ approve: false }));
    scene
      .click(button("Approve & continue"))
      .emitted(Decision.Decided({ approve: true }));

    const pending = yield* HtmlScene.make(Approval, {
      ...props,
      disabled: true,
    });

    pending
      .expect(button("Reject"))
      .toBeDisabled()
      .expect(button("Approve & continue"))
      .toBeDisabled();
  }).pipe(Effect.scoped, Effect.runSync));

it("collapses a patch without losing its contents", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Patch, {
      file: "app.ts",
      lines: ["+new line"],
      added: 1,
      removed: 0,
    });

    const line = Locator.text("+new line");

    scene
      .expect(line)
      .toExist()
      .click(button("Collapse app.ts"))
      .expect(line)
      .toBeAbsent()
      .click(button("Expand app.ts"))
      .expect(line)
      .toExist();
  }).pipe(Effect.scoped, Effect.runSync));

it("keeps source lines that resemble patch headers and aligns hunks", () => {
  const [file] = diffFiles({
    diff: "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -3,2 +6,3 @@\n--- removed\n+++ added\n+second\n context  \n@@ -12 +20 @@\n next\n",
  });

  expect(file.added).toBe(2);
  expect(file.removed).toBe(1);
  const rows = splitLines(numberLines(file.body));
  expect(rows[1].left).toMatchObject({ before: "3", text: "--- removed" });
  expect(rows[1].right).toMatchObject({ after: "6", text: "+++ added" });
  expect(rows[2].left).toBeUndefined();
  expect(rows[3].left).toEqual({ before: "4", after: "8", text: " context  " });
  expect(rows[5].right).toMatchObject({ before: "12", after: "20" });
});
