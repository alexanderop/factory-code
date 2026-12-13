import { Predicate } from "effect";
import { _electron as electron } from "playwright";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";

const server = createServer().listen(0, "127.0.0.1");

await once(server, "listening");

const address = server.address();

assert(address && !Predicate.isString(address));

server.close();

const home = mkdtempSync(join(tmpdir(), "factory-code-desktop-"));

const app = await electron.launch({
  args: ["--user-data-dir=" + join(home, "profile"), resolve(".")],
  env: {
    ...process.env,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_PORT: String(address.port),
    npm_node_execpath: process.execPath,
  },
  timeout: 15000,
});

try {
  const page = await app.firstWindow({ timeout: 15000 });
  page.setDefaultTimeout(5000);
  await page.getByRole("button", { name: "Approve & continue" }).waitFor();
  assert.equal(await page.title(), "Factory Code — Local workspace");
  await page.getByText("Factory Code", { exact: true }).waitFor();
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(mod + "+k");
  await page
    .getByRole("textbox", { name: "Search commands and threads" })
    .waitFor();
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
  console.log(
    "Electron loaded native workspace controls, YAML field help and a valid starter from autocomplete.",
  );
} finally {
  await app.close();
  rmSync(home, { force: true, recursive: true });
}
