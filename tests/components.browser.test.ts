import { BrowserHost } from "@effect/ui/html";
import { Effect, Exit, Scope } from "effect";
import { it, expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Patch } from "../src/components/Patch.ts";
import { Approval, Decision } from "../src/components/Approval.ts";

it("requires a deliberate approval and disables both decisions during submission", async ({
  onTestFinished,
}) => {
  const container = document.createElement("main");
  document.body.append(container);
  const scope = Effect.runSync(Scope.make());
  onTestFinished(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    container.remove();
  });
  const events: unknown[] = [];

  const props = {
    question: "Start work?",
    description: "Run project setup",
    disabled: false,
  };

  const root = await Effect.runPromise(
    BrowserHost.mountEffect(Approval, props, container, {
      onEmit: (event) => events.push(event),
    }).pipe(Scope.provide(scope)),
  );

  const allow = page.getByRole("button", { name: "Approve & continue" });
  const reject = page.getByRole("button", { name: "Reject" });
  await expect.element(allow).toBeEnabled();
  expect(events).toEqual([]);
  await userEvent.tab();
  await expect.element(allow).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => events.slice())
    .toEqual([Decision.Decided({ approve: true })]);
  root.setProps({ ...props, disabled: true });
  await expect.element(allow).toBeDisabled();
  await expect.element(reject).toBeDisabled();
});

it("keeps a removed line distinct from its replacement in the split review", async ({
  onTestFinished,
}) => {
  const container = document.createElement("main");
  document.body.append(container);
  const scope = Effect.runSync(Scope.make());
  onTestFinished(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    container.remove();
  });
  const events: unknown[] = [];

  const props = {
    file: "app.ts",
    lines: ["@@ -12 +12 @@", "-old", "+replacement"],
    added: 1,
    removed: 1,
    review: true,
    split: true,
  };

  await Effect.runPromise(
    BrowserHost.mountEffect(Patch, props, container, {
      onEmit: (event) => events.push(event),
    }).pipe(Scope.provide(scope)),
  );

  const comment = (name: string) =>
    page.getByRole("button", { name, exact: true });

  await comment("Comment on app.ts:12 (removed)").click();
  await comment("Collapse app.ts").click();
  await expect.element(comment("Comment on app.ts:12")).not.toBeInTheDocument();
  await comment("Expand app.ts").click();
  await comment("Comment on app.ts:12").click();
  await expect
    .poll(() => events.slice())
    .toMatchObject([
      { side: "LEFT", line: 12, source: "-old" },
      { side: "RIGHT", line: 12, source: "+replacement" },
    ]);
});
