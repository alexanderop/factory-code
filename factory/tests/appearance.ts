import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, readdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const home = mkdtempSync(join(tmpdir(), "factory-code-theme-"));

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

  const click = (name: string) => button(name).click();

  const screenshot = async (name: string) => {
    if (process.env.THEME_SHOTS)
      await page.screenshot({
        path: join(process.env.THEME_SHOTS, name + ".png"),
      });
  };

  const appearance = async (shade: string, name: string, target = page) =>
    target
      .locator(
        'html[data-theme="' + name + '"][data-appearance="' + shade + '"]',
      )
      .waitFor({ state: "attached" });

  const picker = () => page.keyboard.press("Control+Alt+a");
  const escape = () => page.keyboard.press("Escape");
  const cycle = () => page.keyboard.press("Control+Alt+Shift+a");

  const option = async (name: string, value: string) =>
    page.getByRole("combobox", { name, exact: true }).selectOption(value);

  await page.goto(url);
  await button("Approve & continue").waitFor();
  await appearance("dark", "graphite");

  const settings = page.getByRole("dialog");
  const find = settings.getByRole("textbox", { name: "Search settings" });
  const focused = page.locator(":focus");
  const selected = settings.getByRole("option", { selected: true });

  await page.keyboard.press("Control+,");
  await find.and(focused).waitFor();
  await find.fill("nothing-should-match");
  await settings.getByText("No settings found").waitFor();
  await find.press("Escape");
  assert.equal(await find.inputValue(), "");
  await find.fill("screen reader");
  await selected.filter({ hasText: "Screen reader announcements" }).waitFor();
  await find.press("ArrowUp");
  await selected.filter({ hasText: "Screen reader window title" }).waitFor();
  await find.press("ArrowDown");
  await find.press("Enter");
  await settings
    .getByRole("combobox", { name: "Screen reader announcements" })
    .and(focused)
    .waitFor();
  await page.keyboard.press("Control+f");
  await find.and(focused).waitFor();
  await find.fill("full access");
  await screenshot("settings-results");
  await find.press("Enter");

  const permissions = settings.getByRole("combobox", {
    name: "Default permissions",
  });

  await permissions.and(focused).waitFor();
  assert.equal(await permissions.inputValue(), "standard");
  const days = settings.getByLabel("Inactive days");
  await days.fill("32");
  await find.fill("default permissions");
  await settings.getByRole("option", { name: /Default permissions/ }).click();
  await permissions.and(focused).waitFor();
  assert.equal(await permissions.inputValue(), "standard");
  assert.equal(await days.inputValue(), "32");
  await escape();
  await page.keyboard.press("Control+k");

  const commands = settings.getByRole("textbox", {
    name: "Search commands and threads",
  });

  await commands.fill("terminal font size");
  await commands.press("Enter");
  await settings
    .getByRole("combobox", { name: "Terminal size" })
    .and(focused)
    .waitFor();
  await page.setViewportSize({ width: 390, height: 810 });
  await settings
    .getByRole("button", { name: "Appearance", exact: true })
    .focus();
  await page.keyboard.press("/");
  await find.and(focused).waitFor();
  await find.fill("custom css");
  await find.press("Enter");
  await settings
    .getByRole("textbox", { name: "Custom CSS" })
    .and(focused)
    .waitFor();
  assert.ok(
    await settings
      .getByRole("navigation", { name: "Settings sections" })
      .evaluate((nav) => nav.clientWidth < 80),
  );
  await escape();
  await page.setViewportSize({ width: 1360, height: 875 });

  const tools = page.getByRole("region", { name: "Right panel" });
  await tools.getByRole("button", { name: "Open Factory Studio" }).waitFor();
  await click("Toggle right panel");
  await tools.waitFor({ state: "hidden" });
  await click("Toggle thread details");
  await button("Browse files").waitFor();
  await button("Changes (2)").waitFor();
  await escape();
  await click("Toggle right panel");

  const files = page.getByText("2 changed files", { exact: true });
  const testFile = page.getByText("src/todos.test.mjs", { exact: true });
  await files.click();
  await testFile.waitFor({ state: "hidden" });
  await files.click();
  await testFile.waitFor();

  await page.setViewportSize({ width: 390, height: 810 });
  await button("Toggle thread details").waitFor();
  const review = page.getByRole("region", { name: "Approval required" });
  await review.waitFor();

  for (const name of ["Approve & continue", "Reject"]) {
    const action = review.getByRole("button", { name, exact: true });
    await page.waitForFunction(
      (node) => {
        const rect = node.getBoundingClientRect();

        return (
          rect.top >= 0 &&
          rect.bottom <= innerHeight &&
          node.contains(
            document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            ),
          )
        );
      },
      await action.elementHandle(),
    );
  }

  await click("Toggle thread details");
  await click("Workers");
  await page.getByRole("dialog", { name: "Workers" }).waitFor();
  await escape();
  await button("Workers").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1360, height: 875 });
  await page.reload();
  await tools.waitFor();
  await page.keyboard.press("Control+k");
  await page
    .getByRole("textbox", { name: "Search commands and threads" })
    .fill("Change theme");
  await page.getByRole("button", { name: /Change theme/ }).click();
  await page.getByRole("dialog", { name: "Appearance" }).waitFor();
  await escape();
  await click("Settings");
  await click("Appearance");
  await click("Harbor dark");
  await appearance("dark", "harbor");
  await screenshot("picker");
  await click("Fern light");
  await appearance("light", "fern");
  await click("System");
  await page.emulateMedia({ colorScheme: "dark" });
  await appearance("dark", "harbor");
  await page.emulateMedia({ colorScheme: "light" });
  await appearance("light", "fern");
  await option("Conversation font", "Serif");
  await option("Chat size", "17");
  await option("Terminal size", "15");
  await page.getByLabel("Panel animations").fill("200");
  await escape();
  await screenshot("light");
  await page.reload();
  await button("Approve & continue").waitFor();
  await appearance("light", "fern");
  assert.equal(
    await page
      .locator(".request-content")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
    "17px",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await page
      .locator(".sidebar")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  const other = await context.newPage();
  await other.goto(url);
  await appearance("light", "fern", other);
  await cycle();
  await page.emulateMedia({ colorScheme: "dark" });
  await appearance("light", "fern");
  await cycle();
  await appearance("dark", "harbor");
  await appearance("dark", "harbor", other);
  await picker();

  const storage = () =>
    page.evaluate(() => localStorage.getItem("factory-code.appearance.v1"));

  const before = await storage();
  await click("Import theme");
  await page
    .getByLabel("Theme JSON")
    .fill(
      '{ // a light VS Code theme\n "name":"Day", "colors":{"editor.background":"#fff"}, "radius":0,}',
    );
  await click("Load palette");
  await appearance("light", "preview");
  assert.equal(await storage(), before);
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".composer")!).borderRadius ===
      "0px",
  );
  await other.keyboard.press("Control+Alt+a");
  await other.getByRole("button", { name: "Fern dark", exact: true }).click();
  await appearance("dark", "fern", other);
  await other.keyboard.press("Escape");
  await appearance("light", "preview");
  await click("Cancel");
  await appearance("dark", "fern");
  await click("Harbor dark");
  await appearance("dark", "harbor");
  await page.getByRole("switch", { name: "Project theme" }).click();
  await click("Sunset light");
  await appearance("light", "sunset");
  await page.getByRole("switch", { name: "Project theme" }).click();
  await appearance("dark", "harbor");
  await page.getByText("Background and custom CSS", { exact: true }).click();
  await page.getByLabel("Background image").setInputFiles({
    name: "pixel.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvKAAAAAElFTkSuQmCC",
      "base64",
    ),
  });
  await page.getByLabel("Background opacity").fill("24");
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".feed")!, "::before").opacity ===
      "0.24",
  );
  await click("Remove image");
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".feed")!, "::before")
        .backgroundImage === "none",
  );
  await page.getByLabel("Custom CSS").fill(".composer { border-radius: 2px; }");
  await click("Apply CSS");
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".composer")!).borderRadius ===
      "2px",
  );
  await page.getByLabel("Custom CSS").fill("");
  await click("Apply CSS");
  await page.waitForFunction(
    () => !document.getElementById("appearance-rules"),
  );
  await page.getByText("Background and custom CSS", { exact: true }).click();
  await click("Create theme");
  await page.getByLabel("Theme name").fill("Reorder");
  await page.getByText("Syntax highlighting", { exact: true }).click();
  await page.getByLabel("YAML keywords", { exact: true }).fill("#ffeedd");
  await page.getByText("Additional colors", { exact: true }).click();
  await page.locator('input[aria-label="Sidebar"]').fill("#101010");
  await click("Save and apply");
  await button("Reorder dark").waitFor();
  await other
    .locator('html[data-theme^="custom-"]')
    .waitFor({ state: "attached" });
  await click("Edit Reorder");
  await other.keyboard.press("Control+Alt+a");
  await other
    .getByRole("combobox", { name: "Chat size", exact: true })
    .selectOption("18");
  await page.waitForFunction(
    () =>
      document.documentElement.style.getPropertyValue("--chat-size") === "18px",
  );
  await page.getByLabel("Theme name").fill("Updated");
  await click("Save and apply");
  await button("Updated dark").waitFor();
  await click("Edit Updated");
  await click("Remove");
  await click("Remove theme");
  await other.close();
  await click("Harbor dark");
  await appearance("dark", "harbor");
  await click("Create theme");
  await page.getByLabel("Theme name").fill("Moss");
  await page.getByLabel("Canvas", { exact: true }).fill("#091613");
  await page.getByLabel("Accent", { exact: true }).fill("#61eb8d");
  await screenshot("custom");
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key !== "factory-code.appearance.v1")
        return set.call(this, key, value);
      Storage.prototype.setItem = set;
      throw new DOMException("Storage full", "QuotaExceededError");
    };
  });
  await click("Save and apply");
  await page.getByText(/Could not save your theme/).waitFor();
  assert.equal(await page.getByLabel("Theme name").inputValue(), "Moss");
  await appearance("dark", "preview");
  await click("Save and apply");
  await button("Moss dark").waitFor();
  await page
    .locator('html[data-theme^="custom-"]')
    .waitFor({ state: "attached" });
  const customId = await page.locator("html").getAttribute("data-theme");
  assert.ok(customId && customId.startsWith("custom-"));
  await escape();
  await page.reload();
  await appearance("dark", customId);
  await picker();
  await click("Edit Moss");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export Moss dark" }).click();
  const saved = await (await download).path();
  const raw = JSON.parse(readFileSync(saved, "utf8"));
  assert.equal(raw.canvas, "#091613");
  assert.equal(raw.accent, "#61eb8d");
  await click("Remove");
  await click("Remove theme");
  await appearance("dark", "graphite");
  await click("Create theme");
  await page.getByText("Import JSON", { exact: true }).click();
  await page.getByLabel("Theme JSON").fill("invalid");
  await click("Load palette");
  await page.getByText(/Could not read the theme/).waitFor();
  await page.getByLabel("Choose theme file").setInputFiles(saved);
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>('[aria-label="Theme name"]')
        ?.value === "Moss",
  );
  await click("Save and apply");
  await button("Moss dark").waitFor();
  await page.setViewportSize({ width: 390, height: 810 });
  await screenshot("mobile");
  assert.ok(
    await page
      .locator(".dialog-body")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await click("Restore defaults");
  await appearance("dark", "graphite");
  await escape();
  await page.setViewportSize({ width: 1360, height: 875 });
  await click("Approve & continue");
  await page.getByText("Run completed", { exact: true }).waitFor();
  const log = page.getByText(/ignores a repeated submission/).first();
  await log.waitFor({ state: "hidden" });
  await page.getByText("Test output", { exact: true }).click();
  await log.waitFor();

  const worktrees = join(home, "worktrees");
  const cwd = join(worktrees, readdirSync(worktrees)[0]);

  const connected = page.locator(".shell-screen[data-connected=true]");

  async function enter(command: string, expected: string) {
    await connected.waitFor();
    await page.keyboard.type(command);
    await page.keyboard.press("Enter");

    for (let i = 0; i < 100; i++) {
      try {
        if (
          readFileSync(join(cwd, "from shell.txt"), "utf8").trim() === expected
        )
          return;
      } catch {}

      await delay(25);
    }

    assert.fail("No shell output for " + expected);
  }

  await click("Toggle terminal");
  await enter(
    'export MY_VALUE=alpha; echo "$MY_VALUE" > "from shell.txt"',
    "alpha",
  );

  await connected.click();
  await page.keyboard.press("Control+Alt+a");
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.keyboard.press("Control+c");
  await page.getByText("Run completed", { exact: true }).click();
  await picker();
  await click("Harbor light");
  await option("Terminal size", "18");
  await option("Code size", "19");
  await escape();
  await appearance("light", "harbor");
  await connected.click();
  await enter('echo "after-$MY_VALUE" > "from shell.txt"', "after-alpha");
  await screenshot("terminal");
  await click("Kill terminal");
  await button("Reconnect").waitFor();
  await click("Hide terminal");
  await page.keyboard.press("Control+Alt+p");
  await click("Open from shell.txt");
  const editor = page.getByRole("textbox", { name: "Edit from shell.txt" });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("unsaved");
  await button("Discard edits").waitFor();
  await picker();
  await click("Moss dark");
  await escape();
  await button("Discard edits").waitFor();
  assert.equal((await editor.innerText()).trim(), "unsaved");
  assert.equal(
    await editor.evaluate((el) => getComputedStyle(el).fontSize),
    "19px",
  );
  await editor.click();
  await page.keyboard.press("ControlOrMeta+z");
  await button("Reload file").waitFor();
  assert.equal((await editor.innerText()).trim(), "after-alpha");
  assert.deepEqual(errors, []);
  console.log(
    "Appearance presets, pairing, OS updates, custom themes, reload, terminal and editor continuity passed.",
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
