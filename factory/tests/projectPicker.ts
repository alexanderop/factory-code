import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-code-picker-")));

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
    GIT_AUTHOR_NAME: "Example",
    GIT_AUTHOR_EMAIL: "demo@example.org",
    GIT_COMMITTER_NAME: "Example",
    GIT_COMMITTER_EMAIL: "demo@example.org",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();

const context = await browser.newContext({
  viewport: { width: 1360, height: 875 },
  colorScheme: "light",
});

const page = await context.newPage();

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

page.setDefaultTimeout(6000);

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const dialog = page.getByRole("dialog");

  const row = (name: string) =>
    dialog.getByRole("button", { name, exact: true });

  const search = dialog.getByRole("textbox", { name: "Search projects" });
  const message = page.getByRole("textbox", { name: "Message", exact: true });

  const open = async () => {
    await page.keyboard.press("Control+n");
    await search.waitFor();
    assert(await search.evaluate((node) => node === document.activeElement));
  };

  const path = join(home, "orchard-demo");
  mkdirSync(join(path, "public"), { recursive: true });
  writeFileSync(
    join(path, "index.html"),
    '<link rel="icon" href="/leaf.svg" />',
  );
  writeFileSync(
    join(path, "public", "leaf.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="8" fill="green"/></svg>',
  );
  git(path, "init", "-b", "main");
  git(
    path,
    "-c",
    "user.name=Demo",
    "-c",
    "user.email=user@example.org",
    "commit",
    "--allow-empty",
    "-m",
    "Seed",
  );

  await page.goto(url);
  await button("Approve & continue").waitFor();
  const back = button("Go back in chats");
  const forward = button("Go forward in chats");
  assert(await back.isDisabled());
  assert(await forward.isDisabled());

  const palette = dialog.getByRole("textbox", {
    name: "Search commands and threads",
  });

  const section = (name: string) =>
    dialog.getByRole("group", { name, exact: true });

  await page.keyboard.press("Control+k");
  await section("Actions").waitFor();
  assert.equal(await section("Recent Threads").count(), 0);
  await palette.press("Enter");
  await message.waitFor();
  await page.keyboard.press("Control+k");
  await section("Recent Threads").waitFor();
  assert.equal(
    await row("New thread in todo-app").getAttribute("aria-current"),
    "true",
  );
  await palette.press("ArrowUp");
  const recent = row("Fix duplicate todos");
  assert.equal(await recent.getAttribute("aria-current"), "true");
  await page.waitForFunction(() => {
    const row = document.querySelector('[aria-current="true"].palette-item');
    const list = row?.closest(".palette-results");

    return (
      row &&
      list &&
      row.getBoundingClientRect().bottom <=
        list.getBoundingClientRect().bottom + 1
    );
  });
  assert(await palette.evaluate((node) => node === document.activeElement));
  await page.keyboard.type("fxdup");
  await section("Threads")
    .getByRole("button", { name: "Fix duplicate todos" })
    .waitFor();
  await palette.fill("todo-app");
  await section("Projects").waitFor();
  assert.equal(await row("todo-app").getAttribute("aria-current"), "true");
  await palette.fill(">todo-app");
  assert.equal(await section("Threads").count(), 0);
  assert.equal(await section("Projects").count(), 0);
  await section("Actions").waitFor();
  await palette.fill("zzzz-nothing-zzzz");
  await dialog.getByText("No results found.").waitFor();
  await palette.fill("add project");
  await palette.press("Enter");
  await row("New project").click();
  await dialog
    .getByRole("textbox", { name: "Project folder name" })
    .press("Backspace");
  await dialog.getByRole("textbox").press("Backspace");
  assert.equal(await palette.inputValue(), "add project");
  await palette.fill("");
  await palette.press("ArrowDown");
  await page.keyboard.press("Enter");
  await search.press("Backspace");
  assert.equal(
    await row("New thread in…").getAttribute("aria-current"),
    "true",
  );
  await palette.fill(home + "/orch");
  await row("orchard-demo").waitFor();
  await palette.press("Tab");
  assert.equal(await palette.inputValue(), path + "/");
  await row("Back").click();
  await palette.fill("notifications");
  await section("Settings").waitFor();
  await palette.press("Enter");
  await page.getByRole("dialog", { name: "Notifications" }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+n");
  await section("Projects").waitFor();
  assert.equal(await search.getAttribute("placeholder"), "Search...");
  assert.match(await row("todo-app").innerText(), /Current · Local ·/);
  assert.match(await row("No project").innerText(), /(?:⌥⌘N|Ctrl \+ Alt \+ N)/);
  await search.press("Backspace");
  await palette.waitFor();
  await palette.press("Escape");
  await open();
  await row("Back").click();
  await palette.press("Escape");
  await open();
  await search.press("Control+Alt+o");
  await row("Local folder").waitFor();
  await row("Back").click();
  await search.press("ArrowDown");
  assert.equal(await row("No project").getAttribute("aria-current"), "true");
  await search.press("ArrowUp");
  await search.press("Enter");
  await message.fill("Keep the original draft");

  await open();
  await search.fill("ordmo");
  await row("orchard-demo").waitFor();
  await search.press("Enter");
  assert.equal(await search.inputValue(), path + "/");
  await search.fill(home + "/orcha");
  await search.press("Tab");
  await page.waitForFunction(
    (value) =>
      document.querySelector<HTMLInputElement>('[aria-label="Search projects"]')
        ?.value === value,
    path + "/",
  );
  await search.press("Enter");
  await dialog.waitFor({ state: "hidden" });
  await page
    .getByText("This repository opens in direct agent mode.", { exact: true })
    .waitFor();

  // Broken images still have a box, so check that the browser decoded it.
  const loaded = (scope: ReturnType<typeof page.locator>) =>
    scope
      .locator("img.project-image")
      .evaluate(async (img: HTMLImageElement) => {
        await img.decode();

        return img.naturalWidth > 0;
      });

  assert(await loaded(page.locator(".project-name")));
  await open();
  assert(await loaded(row("orchard-demo")));
  assert.equal(await row("todo-app").locator("img").count(), 0);
  await row("Project menu for orchard-demo").click();
  await row("Project settings").click();
  await row("Star").click();
  await row("Save changes").click();
  await page.locator(".project-name svg").waitFor();
  assert.equal(await page.locator("img.project-image").count(), 0);
  await row("Reset").click();
  await row("Save changes").click();
  assert(await loaded(page.locator(".project-name")));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await message.click();
  await page.keyboard.type("An orchard draft");
  await message.getByText("An orchard draft").waitFor();

  await message.press("Control+[");
  await message.getByText("Keep the original draft").waitFor();
  await back.click();
  await button("Approve & continue").waitFor();
  assert(await back.isDisabled());
  await page.keyboard.press("Control+]");
  await message.getByText("Keep the original draft").waitFor();
  await forward.click();
  await message.getByText("An orchard draft").waitFor();
  assert(await forward.isDisabled());

  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true })
    .click();
  await search.fill("tdap");
  await search.press("Enter");
  await message.getByText("Keep the original draft").waitFor();
  await open();
  await search.fill("orch");
  await search.press("Escape");
  await message.getByText("Keep the original draft").waitFor();
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Message",
  );
  await open();
  await search.fill("orch");
  await search.press("Enter");
  await message.getByText("An orchard draft").waitFor();

  await button("Filter threads").click();
  await row("orchard-demo").click();
  await open();
  await search.press("ArrowDown");
  assert.equal(await row("No project").getAttribute("aria-current"), "true");
  await search.press("Meta+2");
  await message.getByText("Keep the original draft").waitFor();
  await open();
  await search.fill("orch");
  await search.press("Control+1");
  await message.getByText("An orchard draft").waitFor();

  await page.keyboard.press("Control+Shift+n");
  await message.fill("/add-project");
  await message.press("Enter");
  await row("Local folder").click();
  const field = dialog.getByRole("textbox");
  assert.equal(await field.inputValue(), "~/");
  await field.fill("../orch");
  await row("orchard-demo").waitFor();
  await field.press("ArrowDown");
  await field.press("Tab");
  assert.equal(await field.inputValue(), "../orchard-demo/");
  await field.fill(home + "/missing-directory/");
  await dialog.getByText(/Folder unavailable/).waitFor();
  await row("Back").click();
  await field.fill("https://example.org/team/project.git");
  await field.press("Enter");
  assert.equal(
    await dialog
      .getByRole("textbox", { name: "Project folder name" })
      .inputValue(),
    "project",
  );
  assert.equal(
    await dialog.getByRole("textbox", { name: "Repository URL" }).inputValue(),
    "https://example.org/team/project.git",
  );
  await page.keyboard.press("Escape");

  await open();
  await row("Add project").click();
  await row("New project").click();
  const name = dialog.getByRole("textbox", { name: "Project folder name" });
  await name.fill("sample-project");
  await name.press("Enter");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(
    git(join(home, "projects", "sample-project"), "show", "HEAD:README.md"),
    "# sample-project\n",
  );
  await open();
  const destination = join(home, "custom-location");
  await search.fill(destination);
  await row("Create & Add").waitFor();
  await search.press("Enter");
  assert.equal(await name.inputValue(), destination);
  await name.press("Enter");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(
    git(destination, "show", "HEAD:README.md"),
    "# custom-location\n",
  );
  await open();
  await search.fill("s");
  assert.notEqual(await row("No project").getAttribute("aria-current"), "true");
  await search.fill("");
  await row("Pin sample-project").click();
  await row("Unpin sample-project").waitFor();
  assert.equal(
    await row("sample-project").getAttribute("aria-current"),
    "true",
  );
  await search.press("Escape");
  await page.reload();
  await page.getByRole("main").waitFor();
  await page.setViewportSize({ width: 390, height: 700 });
  await open();
  await row("Unpin sample-project").waitFor();
  await search.press("Control+Alt+n");
  await button("Scratch workspace").waitFor();
  await open();
  await row("Unpin sample-project").click();
  await row("Pin sample-project").waitFor();
  await row("Project menu for sample-project").click();
  await row("Project settings").click();
  await row("Models and reasoning").click();
  await dialog
    .getByText("Default for sample-project", { exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await button("Scratch workspace").waitFor();

  await open();
  await row("Project menu for sample-project").click();
  await row("Project settings").click();
  await row("Remove project").click();
  await dialog
    .getByText(join(home, "projects", "sample-project"), { exact: true })
    .waitFor();
  await row("Remove project").click();
  await dialog.waitFor({ state: "hidden" });
  await button("Scratch workspace").waitFor();
  await open();
  assert.equal(await row("sample-project").count(), 0);
  await row("orchard-demo").waitFor();
  await search.press("Escape");
  // An existing shortcut takes priority over a newly introduced default.
  await page.evaluate(() =>
    localStorage.setItem(
      "factory-code.shortcuts.v1",
      JSON.stringify({ keys: "mod+[" }),
    ),
  );
  await page.reload();
  await page.getByRole("main").waitFor();
  await page.keyboard.press("Control+[");
  await dialog
    .getByRole("textbox", { name: "Search shortcuts" })
    .fill("go back in chats");
  await row("Change Go back in chats").getByText("Unassigned").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Command palette, project shortcuts, saved pins, draft switching, folder browsing and creation passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error((await page.locator("body").innerText()).slice(-900), errors);
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
