import { BrowserHost } from "@effect/ui/html";
import { Effect, Exit, Scope } from "effect";
import { it, expect, vi } from "vitest";
import { page } from "vitest/browser";
import { ThemeEditor } from "../src/features/appearance/ThemeEditor.ts";
import { builtins, duplicate } from "../src/features/appearance/state.ts";
import {
  GalleryEvent,
  ThemeGallery,
} from "../src/features/appearance/ThemeGallery.ts";

it("keeps edits local, ignores a superseded file and restores the workspace on disposal", async ({
  onTestFinished,
}) => {
  const node = document.createElement("section");
  document.body.append(node);
  const scope = Effect.runSync(Scope.make());
  const close = () => Effect.runPromise(Scope.close(scope, Exit.void));
  onTestFinished(async () => {
    await close();
    node.remove();
    vi.restoreAllMocks();
  });
  const events: unknown[] = [];
  const initial = { ...duplicate(builtins[1].dark), importing: true };
  await Effect.runPromise(
    BrowserHost.mountEffect(ThemeEditor, { initial }, node, {
      onEmit: (e) => events.push(e),
    }).pipe(Scope.provide(scope)),
  );
  const pending = Promise.withResolvers<string>();

  const read = vi
    .spyOn(File.prototype, "text")
    .mockReturnValueOnce(pending.promise);

  const file = page.getByLabelText("Choose theme file");
  await file.upload(new File(["{}"], "old.json", { type: "application/json" }));
  expect(read).toHaveBeenCalledOnce();
  await page
    .getByLabelText("Theme JSON")
    .fill('{"name":"Pasted","canvas":"#fefefe","accent":"#334455"}');
  await page.getByRole("button", { name: "Load palette" }).click();
  const name = page.getByLabelText("Theme name");
  await expect.element(name).toHaveValue("Pasted");
  await expect
    .poll(() => document.documentElement.dataset.appearance)
    .toBe("light");
  pending.resolve('{"name":"Old file","canvas":"#000000"}');
  await pending.promise;
  await new Promise(requestAnimationFrame);
  await expect.element(name).toHaveValue("Pasted");
  expect(events).toHaveLength(0);
  await page.getByRole("button", { name: "Save and apply" }).click();
  await expect
    .poll(() => events.slice())
    .toMatchObject([{ editor: { theme: { name: "Pasted" } } }]);
  await close();
  expect(document.documentElement.dataset.theme).toBe("graphite");
});

it("filters the gallery locally and emits one selection", async ({
  onTestFinished,
}) => {
  const node = document.createElement("section");
  document.body.append(node);
  const scope = Effect.runSync(Scope.make());
  onTestFinished(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    node.remove();
  });
  const events: unknown[] = [];
  await Effect.runPromise(
    BrowserHost.mountEffect(
      ThemeGallery,
      {
        custom: [{ ...builtins[1].dark, id: "custom-one", name: "Ocean" }],
        light: "graphite",
        dark: "graphite",
        shade: "dark",
        current: "graphite",
        pinned: false,
      },
      node,
      { onEmit: (e) => events.push(e) },
    ).pipe(Scope.provide(scope)),
  );
  await page.getByRole("searchbox", { name: "Search themes" }).fill("Oce");
  await expect
    .element(page.getByRole("button", { name: "Harbor dark" }))
    .not.toBeInTheDocument();
  expect(events).toHaveLength(0);
  await page.getByRole("button", { name: "Ocean dark" }).click();
  await expect
    .poll(() => events.slice())
    .toEqual([GalleryEvent.Select({ id: "custom-one", shade: "dark" })]);
});
