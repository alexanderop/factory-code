import type { Page, Locator } from "playwright";
import assert from "node:assert/strict";

export function readPrompt(field: Locator) {
  // Each editable line has a placeholder break when empty. innerText counts it twice.
  return field.evaluate((node) =>
    node instanceof HTMLTextAreaElement
      ? node.value
      : Array.from(node.children, (child) => child.textContent).join("\n"),
  );
}

export async function toggleRichComposer(page: Page) {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();

  await click("Settings");
  await click("Chat");
  const control = page.getByRole("switch", { name: "Rich text composer" });
  const was = await control.isChecked();
  await control.click();
  await page
    .getByRole("switch", { name: "Rich text composer", checked: !was })
    .waitFor();
  await page.keyboard.press("Escape");
}

export async function richComposer(page: Page) {
  const field = page.getByRole("textbox", { name: "Message", exact: true });
  const press = (key: string) => field.press(key);

  const check = async (text: string) =>
    assert.equal(await readPrompt(field), text);

  await field.fill("one");
  await press("Alt+Enter");
  await check("one\n");
  await field.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    repeat: true,
  });
  await field.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    keyCode: 229,
  });
  await check("one\n");
  await field.fill("- [x] ship");
  await press("Shift+Enter");
  await check("- [x] ship\n- [ ] ");
  await page.keyboard.type("review");
  await press("Tab");
  await check("- [x] ship\n  - [ ] review");
  await press("Shift+Tab");
  await check("- [x] ship\n- [ ] review");
  await press("Shift+Enter");
  await press("Shift+Enter");
  await check("- [x] ship\n- [ ] review\n");
  await field.fill("```ts");
  await press("Enter");
  await page.keyboard.type("  main()");
  await press("Enter");
  await check("```ts\n  main()\n  \n```");
  await press("Enter");
  await press("Enter");
  await page.keyboard.type("Explain this");
  await check("```ts\n  main()\n```\nExplain this");
  await field.fill("priority");
  await press("ControlOrMeta+a");
  await page.keyboard.type("*");
  await check("*priority*");
  await press("ControlOrMeta+z");
  await check("priority");
  await field.fill("**priority**");
  const bold = field.getByText("priority", { exact: false }).last();
  await press("End");

  const markerSize = () =>
    field.evaluate((node) => {
      const span = Array.from(node.querySelectorAll("span")).find(
        (s) => s.textContent === "**",
      );

      return span ? getComputedStyle(span).fontSize : null;
    });

  assert.equal(await markerSize(), "0px");
  await press("ArrowLeft");
  await press("ArrowLeft");
  assert.notEqual(await markerSize(), "0px");
  assert(
    Number(await bold.evaluate((el) => getComputedStyle(el).fontWeight)) >= 600,
  );

  const formatted =
    "# Review the patch\n\n- [x] **Reproduce** the issue\n- [ ] Check `git status` before editing\n\n> Keep the change *small*.";

  await field.fill(formatted);
  await field.blur();
  await check(formatted);

  if (process.env.MARKDOWN_SCREENSHOT)
    await page.screenshot({ path: process.env.MARKDOWN_SCREENSHOT });
  await toggleRichComposer(page);
  assert.equal(await field.inputValue(), formatted);
  await field.fill("one");
  await press("Alt+Enter");
  await field.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    repeat: true,
  });
  assert.equal(await field.inputValue(), "one\n");
  await field.fill("- stay plain");
  await press("Shift+Enter");
  assert.equal(await field.inputValue(), "- stay plain\n");
  await page.reload();
  assert.equal(await field.inputValue(), "- stay plain\n");
  await toggleRichComposer(page);
  await check("- stay plain\n");
  await field.fill("");
}
