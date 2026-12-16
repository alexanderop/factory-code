import { test, expect } from "@playwright/test";

test("create, move, comment, filter and reload an issue", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("12 issues · 35 points")).toBeVisible();
  await page.getByRole("button", { name: /New issue/ }).click();
  await page.getByLabel("Issue title").fill("Test the factory");
  await page.getByRole("combobox", { name: "Assignee" }).selectOption("Leo Park");
  await page.getByRole("button", { name: "Create issue" }).click();
  const issue = page.getByRole("button", { name: /Test the factory/ });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(issue).toBeVisible();
  await issue.dragTo(page.getByRole("region", { name: "Done" }), {
    sourcePosition: { x: 10, y: 12 },
    targetPosition: { x: 10, y: 20 },
  });
  await expect(
    page.getByRole("region", { name: "Done" }).getByText("Test the factory"),
  ).toBeVisible();
  await issue.click();
  await page.getByLabel("Add comment").fill("Looks good");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await page.getByRole("searchbox").fill("test the factory");
  await expect(page.getByText("1 issue · 1 point")).toBeVisible();
  await issue.click();
  await expect(page.getByText("Looks good")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("Done");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /My issues/ }).click();
  await expect(issue).toBeHidden();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Reset board" }).click();
  await expect(page.getByText("12 issues · 35 points")).toBeVisible();
  await expect(issue).toBeHidden();
});
test("switch themes and browse scenarios on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Show navigation").click();
  await page.getByLabel("Toggle dark mode").click();
  await page.reload();
  await expect(page.locator(".shell")).toHaveClass(/dark/);
  await page.getByLabel("Show navigation").click();
  await page.getByRole("button", { name: "Test scenarios" }).click();
  await expect(page.getByRole("button", { name: "Copy Rework" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Close navigation").click();
  await expect(page.getByRole("heading", { name: "Launch board" })).toBeVisible();
});
