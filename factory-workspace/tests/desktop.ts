import { prepareWorkspace } from "./fixtureWorkspace.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { zipFixture, secret } from "./archiveFixture.ts";
import { inventory } from "./databaseFixture.ts";
import { manual } from "./pdfFixture.ts";
import { Predicate } from "effect";
import { _electron as electron } from "playwright";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { createServer as site } from "node:http";
import { once } from "node:events";

const server = createServer().listen(0, "127.0.0.1");

await once(server, "listening");

const address = server.address();

assert(address && !Predicate.isString(address));

server.close();

const home = mkdtempSync(join(tmpdir(), "factory-code-desktop-"));

const packaged = process.env.FACTORY_CODE_TEST_DESKTOP;

await prepareWorkspace(home);

const themeRoot = join(home, ".vscode/extensions/fixture.theme");

mkdirSync(themeRoot, { recursive: true });

writeFileSync(
  join(themeRoot, "package.json"),
  JSON.stringify({
    contributes: {
      themes: [
        { label: "Fixture Ink", uiTheme: "vs-dark", path: "./ink.json" },
        { label: "Fixture Day", uiTheme: "vs", path: "./day.json" },
      ],
    },
  }),
);

writeFileSync(
  join(themeRoot, "ink.json"),
  '{"colors":{"editor.background":"#0c1122"}}',
);

writeFileSync(
  join(themeRoot, "day.json"),
  '{"colors":{"editor.background":"#fafafa"}}',
);

const app = await electron.launch({
  ...(packaged ? { executablePath: packaged } : undefined),
  args: [
    "--user-data-dir=" + join(home, "profile"),
    ...(packaged ? [] : [resolve(".")]),
  ],
  env: {
    ...process.env,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
    FACTORY_CODE_PORT: String(address.port),
    npm_node_execpath: process.execPath,
  },
  timeout: 15000,
});

const preview = site((_, res) =>
  res.end("<title>Desktop preview</title><p>Preview content</p>"),
).listen(0, "127.0.0.1");

await once(preview, "listening");

const local = preview.address();

assert(local && !Predicate.isString(local));

try {
  const page = await app.firstWindow({ timeout: 15000 });
  await traceJourney(page);
  page.setDefaultTimeout(5000);
  await page.getByRole("button", { name: "Approve & continue" }).waitFor();
  assert.equal(await page.title(), "Factory Code — Local workspace");
  await page.getByText("Factory Code", { exact: true }).waitFor();

  const thread = await page
    .locator('[data-sidebar-id][aria-current="true"]')
    .getAttribute("data-sidebar-id");

  assert(thread);
  // Point desktop theme discovery at an isolated extension directory. The
  // server has already started with the usual browser cache location.
  await app.evaluate((_, home) => {
    process.env.HOME = home;
    process.env.USERPROFILE = home;
  }, home);

  const editors = await page.evaluate(() =>
    window.factoryCodeDesktop?.editors(),
  );

  assert(editors);

  if (editors.length) {
    await page.getByRole("button", { name: "Toggle thread details" }).click();
    await page
      .getByRole("button", { name: "Open in " + editors[0], exact: true })
      .waitFor();
    await assert.rejects(
      page.evaluate(
        (id) => window.factoryCodeDesktop?.open(id, false, "/bin/sh"),
        thread,
      ),
      /Editor unavailable/,
    );

    if (editors.length > 1) {
      await page.getByRole("button", { name: "Choose editor" }).click();
      const picker = page.getByRole("dialog", { name: "Choose editor" });

      for (const editor of editors)
        await picker
          .getByRole("button", { name: "Open in " + editor, exact: true })
          .waitFor();
      await page.keyboard.press("Escape");
    } else await page.keyboard.press("Escape");
  }

  const mod = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(mod + "+Alt+a");
  await page.getByRole("dialog", { name: "Appearance" }).waitFor();
  await page
    .getByRole("button", { name: "VS Code themes", exact: true })
    .click();
  const variants = page.getByRole("combobox", { name: "Theme variant" });
  await variants.selectOption({ label: "Fixture Ink" });
  await page.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--bg") === "#0c1122",
  );
  await variants.selectOption({ label: "Fixture Day" });
  await page
    .locator('html[data-theme="preview"][data-appearance="light"]')
    .waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Orchid light" }).click();
  await page
    .locator('html[data-theme="orchid"][data-appearance="light"]')
    .waitFor({ state: "attached" });
  await page.keyboard.press("Escape");
  // Selecting a preset updates the UI before its queued save completes.
  await page.waitForFunction(() =>
    localStorage
      .getItem("factory-code.appearance.v1")
      ?.includes('"light":"orchid"'),
  );
  await page.reload();
  await page
    .locator('html[data-theme="orchid"][data-appearance="light"]')
    .waitFor({ state: "attached" });
  await page
    .getByRole("button", { name: "Toggle terminal", exact: true })
    .click();
  const firstPane = page.locator('[data-slot="1"] [data-connected=true]');
  const nextPane = page.locator('[data-slot="2"] [data-connected=true]');
  await firstPane.waitFor();
  await page.keyboard.press(mod + "+d");
  await nextPane.waitFor();
  await page.keyboard.type("echo desktop-$((5+6))");
  await page.keyboard.press("Enter");
  await nextPane.getByText("desktop-11", { exact: true }).waitFor();
  await page.keyboard.press(mod + "+w");
  await nextPane.waitFor({ state: "detached" });
  await firstPane.waitFor();
  await page
    .getByRole("button", { name: "Kill terminal", exact: true })
    .click();
  await page.getByRole("button", { name: "Reconnect", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Hide terminal", exact: true })
    .click();
  await page.keyboard.press(mod + "+Alt+r");
  const bar = page.getByRole("textbox", { name: "Browser address" });
  const popped = app.waitForEvent("window");
  await page.getByRole("button", { name: "Float browser" }).click();
  const floating = await popped;
  await floating
    .getByRole("textbox", { name: "Browser address" })
    .waitFor({ timeout: 8000 });
  await floating.close();
  await page.bringToFront();
  await bar.fill("127.0.0.1:" + local.port);
  await bar.press("Enter");
  await page
    .getByRole("button", { name: "Desktop preview", exact: true })
    .waitFor();
  await page.locator(".preview-screen canvas").waitFor();
  await page.getByRole("button", { name: "Hide browser" }).click();
  await page.keyboard.press(mod + "+k");

  const commands = page.getByRole("textbox", {
    name: "Search commands and threads",
  });

  await commands.press("ArrowDown");
  await page.keyboard.type(">add project");
  await commands.press("Enter");
  await page.getByRole("dialog", { name: "Add project" }).waitFor();
  await page.getByRole("dialog").getByRole("textbox").press("Backspace");
  assert.equal(await commands.inputValue(), ">add project");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.keyboard.press(mod + "+Shift+j");
  await page
    .getByRole("textbox", { name: "HTML source" })
    .fill(
      '<button onclick="this.textContent=typeof window.factoryCodeDesktop">Check bridge</button>',
    );
  await page.getByRole("button", { name: "Add to thread" }).click();
  const widget = page.frameLocator('iframe[title="HTML preview"]');
  await widget.getByRole("button", { name: "Check bridge" }).click();
  await widget.getByText("undefined").waitFor();
  await widget
    .locator('html[data-appearance="light"]')
    .waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Restore defaults" }).click();
  await page.keyboard.press("Escape");
  await widget
    .locator('html[data-appearance="dark"]')
    .waitFor({ state: "attached" });
  await widget.getByText("undefined").waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Global defaults" }).click();
  await page.getByRole("button", { name: "Create factory" }).click();
  await page.getByRole("button", { name: "Edit in Studio" }).waitFor();
  await page.keyboard.press("Escape");
  await page
    .getByRole("main")
    .getByRole("button", { name: "todo-app" })
    .click();
  await page.getByRole("button", { name: "Open folder" }).waitFor();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Add project", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Choose folder" }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press(mod + "+n");
  const projects = page.getByRole("textbox", { name: "Search projects" });
  await projects.fill("tdap");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "todo-app", exact: true })
    .waitFor();
  assert.equal(await page.evaluate(() => window.require === undefined), true);
  await page.keyboard.press("Escape");
  await page.keyboard.press(mod + "+Shift+e");
  await page.getByRole("button", { name: "YAML", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Factory YAML" });
  await editor.getByText("blueprint", { exact: true }).click();
  await page.getByRole("button", { name: /Field help/ }).click();
  await page
    .getByRole("tooltip")
    .getByText("blueprint", { exact: true })
    .first()
    .waitFor();
  await editor.press(mod + "+a");
  await page.keyboard.press("Backspace");
  await page.getByRole("button", { name: /Suggestions/ }).click();
  await page.getByRole("option").filter({ hasText: "Starter YAML" }).waitFor();
  await page.keyboard.press("Enter");
  await editor.getByText("My factory", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Review changes" }).click();
  await page.getByRole("button", { name: "Save factory" }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press(mod + "+n");
  await projects.press("Enter");
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, home);
  await page.getByRole("button", { name: "Mention folder" }).click();
  const field = page.getByRole("textbox", { name: "Message", exact: true });
  await page.waitForFunction((path) => {
    const element = document.querySelector(".message-input");

    return element instanceof HTMLElement && element.innerText.includes(path);
  }, home);
  assert.equal(await field.innerText(), "@" + JSON.stringify(home) + " ");
  await page.getByLabel("Attach files").setInputFiles({
    name: "local.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Desktop attachment"),
  });
  await page.getByRole("button", { name: "Preview local.txt" }).click();
  await page.getByRole("dialog").getByText("Desktop attachment").waitFor();
  await page.keyboard.press("Escape");
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (target) => {
      process.env.FC_TEST_LINK = target;
    };
  });
  await page.getByLabel("Attach files").setInputFiles({
    name: "links.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "[Open docs](https://example.org/docs) [Local](file:///private.txt)",
    ),
  });
  await page.getByRole("button", { name: "Preview links.md" }).click();
  const links = page.getByRole("dialog").getByRole("link");
  const docs = links.filter({ hasText: "Open docs" });
  await docs.waitFor();
  assert.equal(await links.filter({ hasText: "Local" }).count(), 0);
  assert.equal(await app.evaluate(() => process.env.FC_TEST_LINK), undefined);
  await docs.click();
  await page.keyboard.press("Escape");
  assert.equal(
    await app.evaluate(() => process.env.FC_TEST_LINK),
    "https://example.org/docs",
  );
  await page.getByLabel("Attach files").setInputFiles({
    name: "example.html",
    mimeType: "text/html",
    buffer: Buffer.from(
      '<h1>Local page</h1><a data-external href="https://example.org/untrusted">Read</a><script>document.body.innerText="Changed"</script>',
    ),
  });
  await page.getByRole("button", { name: "Preview example.html" }).click();

  const documentPreview = page.frameLocator(
    'iframe[title="HTML preview of example.html"]',
  );

  const localPage = documentPreview.getByRole("heading", {
    name: "Local page",
  });

  await localPage.waitFor();
  assert.equal(
    await localPage.evaluate(() => window.factoryCodeDesktop === undefined),
    true,
  );
  assert.equal(await documentPreview.getByRole("link").count(), 0);
  assert.equal(await documentPreview.locator("script").count(), 0);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page.getByLabel("Attach files").setInputFiles({
    name: "desktop.pdf",
    mimeType: "application/pdf",
    buffer: manual(3),
  });
  await page.getByRole("button", { name: "Preview desktop.pdf" }).click();
  await page
    .getByRole("dialog")
    .locator(".pdf-page[data-rendered]")
    .first()
    .waitFor();
  await page.keyboard.press(mod + "+f");
  const search = page.getByRole("searchbox", { name: "Find in PDF" });
  await search.waitFor();
  assert.ok(await search.evaluate((el) => document.activeElement === el));
  await search.fill("Solarwind");
  await page.getByRole("dialog").getByText("1 of 1", { exact: true }).waitFor();
  await page
    .locator('.pdf-page[data-rendered] canvas[aria-label="Page 2"]')
    .waitFor();
  await page.locator(".pdf-selected").first().waitFor();
  await search.press("Escape");
  await search.waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await page.getByLabel("Attach files").setInputFiles({
    name: "desktop.zip",
    mimeType: "application/zip",
    buffer: await zipFixture(),
  });
  await page.getByRole("button", { name: "Preview desktop.zip" }).click();
  await page.getByRole("button", { name: "Preview private.txt" }).click();
  const archivePassword = page.getByLabel("Archive password");
  await archivePassword.fill(secret);
  await archivePassword.press("Enter");
  await page.getByRole("dialog").getByText("Notes on pear trees").waitFor();
  await page.getByRole("button", { name: "Back to archive" }).click();
  await page.getByRole("button", { name: "Browse docs" }).click();
  await page.getByRole("button", { name: "Preview docs/badge.svg" }).click();
  await page.getByRole("img", { name: "docs/badge.svg" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByLabel("Attach files").setInputFiles({
    name: "desktop.db",
    mimeType: "application/octet-stream",
    buffer: inventory(join(home, "desktop.db")),
  });
  await page.getByRole("button", { name: "Preview desktop.db" }).click();
  const database = page.getByRole("dialog");

  const tablePicker = database.getByRole("button", {
    name: "Table",
    exact: true,
  });

  await tablePicker.press("Enter");
  await database.getByRole("listbox").waitFor();
  await page.keyboard.press("Escape");
  await database.getByRole("listbox").waitFor({ state: "hidden" });
  assert.ok(await tablePicker.evaluate((el) => document.activeElement === el));
  await tablePicker.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await database
    .getByRole("cell", { name: "9223372036854775807", exact: true })
    .waitFor();
  assert.ok(await tablePicker.evaluate((el) => document.activeElement === el));
  await page.keyboard.press("Escape");
  await database.waitFor({ state: "hidden" });
  await app.evaluate(({ app, Notification }) => {
    Object.defineProperty(Notification, "isSupported", { value: () => true });
    Notification.prototype.show = function () {
      process.env.FC_TEST_ALERT = JSON.stringify([
        this.title,
        this.body,
        this.silent,
      ]);
      this.emit("click");
    };

    app.setBadgeCount = (count) => {
      process.env.FC_TEST_BADGE = String(count);

      return true;
    };
  });
  await assert.rejects(
    page.evaluate(() =>
      window.factoryCodeDesktop?.showAlert("missing", "waiting", "Invalid"),
    ),
    /Invalid thread notification/,
  );
  await page.evaluate(async (id) => {
    await window.factoryCodeDesktop?.badge(2);
    await window.factoryCodeDesktop?.showAlert(id, "waiting", "Example thread");
  }, thread);
  await page.getByRole("button", { name: "Approve & continue" }).waitFor();
  assert.equal(
    await app.evaluate(() => process.env.FC_TEST_ALERT),
    JSON.stringify(["Approval needed", "Example thread", true]),
  );
  assert.equal(await app.evaluate(() => process.env.FC_TEST_BADGE), "2");

  if (process.platform === "darwin") {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Threads", exact: true }).click();
    await page
      .getByRole("switch", { name: /Keep running after closing/ })
      .click();
    await page.getByLabel("Maximum recoveries per request").selectOption("2");

    const saving = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/action") &&
        !!r.request().postData()?.includes("ThreadSettings"),
    );

    await page.getByRole("button", { name: "Save thread settings" }).click();
    assert((await saving).ok());
    await page.keyboard.press("Escape");
    await app.evaluate(async ({ BrowserWindow }) => {
      if (BrowserWindow.getAllWindows().length !== 1)
        throw Error("Expected one remaining window.");
      const window = BrowserWindow.getAllWindows()[0];
      await new Promise<void>((done) => {
        window.once("closed", () => done());
        window.close();
      });
    });
    assert.equal(
      await app.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
      ),
      0,
    );

    const [reopened] = await Promise.all([
      app.waitForEvent("window", { timeout: 10000 }),
      app.evaluate(({ app }) => {
        app.emit("activate");
      }),
    ]);

    await reopened
      .getByRole("button", { name: "Settings", exact: true })
      .click();
    await reopened
      .getByRole("button", { name: "Threads", exact: true })
      .click();
    assert.equal(
      await reopened.getByLabel("Maximum recoveries per request").inputValue(),
      "2",
    );
    console.log(
      "Closing the last window kept the host running and activation restored the saved recovery settings.",
    );
  }

  console.log(
    "Electron verified terminal splits and pane shortcuts, notification routing and badges with simulated OS delivery, folder mentions, file previews, simulated external links, native controls and YAML autocomplete.",
  );
} catch (error) {
  await captureFailure(app.context());
  throw error;
} finally {
  preview.close();
  await app.close();
  rmSync(home, { force: true, recursive: true });
}
