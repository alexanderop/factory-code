import type { Page } from "playwright";
import { providerName } from "../shared/contracts.ts";
import { effortLabel, type Effort } from "../shared/models.ts";

const trigger = (page: Page) =>
  page.getByRole("button", { name: "Choose models", exact: true });

const picker = (page: Page) =>
  page.getByRole("dialog", { name: "Choose models" });

const button = (page: Page, name: string) =>
  picker(page).getByRole("button", { name, exact: true });

export async function chooseProvider(page: Page, provider: string) {
  const name = providerName(provider);
  await trigger(page).click();
  await button(page, name).click();
  await button(page, name + " · Provider default").click();

  if (provider === "codex" || provider === "claude-code")
    await button(page, "Done").click();
  await picker(page).waitFor({ state: "hidden" });
}

export async function customModel(page: Page, id: string) {
  await trigger(page).click();
  const search = picker(page).getByRole("textbox", { name: "Search models" });
  await search.fill(id);
  await search.press("Enter");
  await button(page, "Done").click();
}

export async function chooseEffort(page: Page, effort: Effort) {
  await trigger(page).click();
  await picker(page)
    .getByRole("radio", { name: effortLabel(effort), exact: true })
    .click();
  await picker(page).waitFor({ state: "hidden" });
}

export async function selection(page: Page) {
  const title = await trigger(page).getAttribute("aria-description");
  const [provider, model, effort] = title?.split(" · ") ?? [];

  return { provider, model, effort: effort ?? "CLI default" };
}
