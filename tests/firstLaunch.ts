import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { git } from "../server/adapters/workspace.ts";
import { factoryClient } from "../shared/client.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-code-clean-")));

const server = spawn(process.execPath, ["server/main.ts"], {
  env: { ...process.env, FACTORY_CODE_HOME: home, FACTORY_CODE_PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const page = await browser.newPage();

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (e) => errors.push(e.message));

page.setDefaultTimeout(5000);

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);
  const api = factoryClient(url);
  const rail = page.getByRole("complementary");
  const dialog = page.getByRole("dialog");

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  async function empty() {
    await rail.getByText("No threads yet").waitFor();
    await button("Scratch workspace").waitFor();
    await page.getByRole("textbox", { name: "Message", exact: true }).waitFor();
    assert.equal(await button("Approve & continue").count(), 0);
    assert.equal(
      await page.getByText(/offline example|duplicate todos|todo-app/i).count(),
      0,
    );
    const state = await api.state();
    assert.deepEqual(state.projects, []);
    assert.deepEqual(state.runs, []);
    assert.equal(existsSync(join(home, "todo-app")), false);
  }

  await page.goto(url);
  await empty();
  const tools = page.getByRole("region", { name: "Right panel" });
  assert.equal(await tools.count(), 0);
  await button("Toggle right panel").click();
  await tools.waitFor();
  await button("Toggle right panel").click();
  await tools.waitFor({ state: "hidden" });
  await button("Usage").click();
  await dialog
    .getByRole("heading", { name: "No usage reported for this selection" })
    .waitFor();
  await page.keyboard.press("Escape");
  await button("Settings").click();

  const searchSettings = dialog.getByRole("textbox", {
    name: "Search settings",
  });

  await searchSettings.fill("theme");
  assert.equal(
    await dialog.getByRole("button", { name: "Notifications" }).count(),
    0,
  );
  await searchSettings.press("Enter");
  await dialog.getByRole("button", { name: "Harbor dark" }).waitFor();

  const navigation = dialog.getByRole("navigation", {
    name: "Settings sections",
  });

  assert.equal(
    await navigation
      .getByRole("button", { name: "Appearance" })
      .getAttribute("aria-current"),
    "page",
  );
  await navigation.getByRole("button", { name: "General" }).click();
  await dialog.getByText("Agent availability").waitFor();
  await page.setViewportSize({ width: 390, height: 745 });
  await searchSettings.click();
  await searchSettings.fill("theme");
  await searchSettings.press("Enter");
  await dialog.getByRole("button", { name: "Harbor dark" }).waitFor();
  assert.ok(await navigation.evaluate((node) => node.clientWidth < 80));
  await navigation
    .getByRole("button", { name: "Connected workspaces" })
    .click();
  const services = button("Services");
  await services.waitFor();
  assert.ok(
    await services.evaluate(
      (el) => el.getBoundingClientRect().right <= innerWidth,
    ),
  );
  await services.click();
  await button("Diagnostics").waitFor();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.keyboard.press("Escape");

  const projectName = "engineering-workspace-for-integration-tests";
  const repo = join(home, "projects", projectName);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-b", "main");
  git(
    repo,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "--allow-empty",
    "-m",
    "Initial commit",
  );

  await page.keyboard.press("Control+n");
  const search = dialog.getByRole("textbox", { name: "Search projects" });
  await search.fill(repo + "/");
  await dialog
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("This repository opens in direct agent mode.").waitFor();
  const inline = page.getByRole("heading", { name: /What should we build in/ });
  const stacked = page.getByRole("heading", { name: /What should we build\?/ });
  await page.setViewportSize({ width: 1440, height: 800 });
  await inline.waitFor();
  await button("Hide sidebar").waitFor();
  await page.setViewportSize({ width: 1040, height: 800 });
  await stacked.waitFor();
  await page.setViewportSize({ width: 375, height: 760 });
  await stacked.getByRole("button", { name: "Switch project" }).waitFor();
  assert.ok(
    await stacked.evaluate(
      (el) => el.getBoundingClientRect().right <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 800 });
  await inline.waitFor();
  await page.reload();
  await page
    .locator("main > header")
    .getByRole("button", { name: projectName })
    .waitFor();
  await page.keyboard.press("Control+n");
  await button("Project menu for " + projectName).click();
  await button("Project settings").click();
  const name = dialog.getByRole("textbox", { name: "Display name" });
  await name.fill("Engineering");
  await button("Star").click();
  await button("Purple").click();
  await button("Save changes").click();
  const renamed = page.locator("main > header .project-name");
  await dialog.getByText("Engineering", { exact: true }).first().waitFor();
  await page.waitForFunction(() =>
    document
      .querySelector("main .project-name")
      ?.textContent?.includes("Engineering"),
  );
  await button("Refresh project").click();
  await button("Archive project").click();
  await button("Restore project").waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+n");
  await dialog.getByRole("textbox", { name: "Search projects" }).waitFor();
  assert.equal(
    await dialog
      .getByRole("button", { name: "Engineering", exact: true })
      .count(),
    0,
  );
  await page.keyboard.press("Escape");
  await button("Settings").click();
  await button("Projects").click();
  await button("Restore project").click();
  await button("Archive project").waitFor();
  await button("Change project folder").click();
  const replacement = join(home, "replacement");
  mkdirSync(replacement);
  git(replacement, "init", "-b", "main");
  git(
    replacement,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "--allow-empty",
    "-m",
    "Initial commit",
  );
  await dialog
    .getByRole("textbox", { name: "Replacement folder" })
    .fill(replacement);
  await button("Confirm folder change").click();
  await dialog.waitFor({ state: "hidden" });
  await page.reload();
  await renamed.waitFor();
  const updated = (await api.state()).projects[0];
  assert.equal(updated.path, replacement);
  assert.equal(updated.name, "Engineering");
  assert.deepEqual(updated.profile, {
    alias: "Engineering",
    icon: "Star",
    color: "Purple",
    archived: false,
  });
  await page.keyboard.press("Control+n");
  await dialog
    .getByRole("button", { name: "Engineering", exact: true })
    .click({ button: "right" });
  await button("Project settings").click();
  await page.setViewportSize({ width: 390, height: 745 });
  await name.waitFor();
  assert.ok(
    await name.evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
  );
  await button("Remove project").click();
  await button("Cancel").click();
  await name.waitFor();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.keyboard.press("Control+n");
  await dialog
    .getByRole("button", { name: "Engineering", exact: true })
    .click();
  await page
    .locator("main > header")
    .getByRole("button", { name: "Engineering" })
    .click();
  assert.equal((await api.state()).projects[0].example, false);
  await button("Remove project").click();
  await button("Remove project").click();
  await dialog.waitFor({ state: "hidden" });

  if (await button("Show sidebar").isVisible())
    await button("Show sidebar").click();
  await empty();
  await page.reload();
  await empty();
  assert.ok(existsSync(join(repo, ".git")));
  assert.ok(existsSync(join(replacement, ".git")));
  assert.deepEqual(errors, []);
  console.log(
    "Empty startup, first project, last-project removal and reload passed.",
  );
} catch (error) {
  await captureFailure(browser);
  console.error((await page.locator("body").innerText()).slice(0, 600), errors);
  throw error;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
