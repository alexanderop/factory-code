import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { Predicate } from "effect";
import { BrowserAction } from "../shared/browser.ts";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { once } from "node:events";
import {
  existsSync,
  readFileSync,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { git } from "../server/adapters/workspace.ts";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const home = mkdtempSync(join(tmpdir(), "factory-code-preview-"));
const repo = join(home, "site");

mkdirSync(repo);

git(repo, "init", "-b", "main");

git(
  repo,
  "-c",
  "user.name=Demo",
  "-c",
  "user.email=demo@example.org",
  "commit",
  "--allow-empty",
  "-m",
  "Initial commit",
);

const app = createServer((req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.end(`<!doctype html><title>${req.url === "/next" ? "Next" : "Playground"}</title>
    <style>body{display:grid;place-content:center;height:100vh;margin:0;font:24px system-ui;background:#f4f6fb;color:#21324a}
    button,input{height:60px;width:240px;font-size:20px;box-sizing:border-box}button{background:#324fbd;color:white;border:0}</style>
    <input aria-label="Name" id="who"><button id="greet">Greet</button><div id="output" style="height:60px"></div>
    <script>console.log('Playground ready',localStorage.getItem('visited')||'fresh');localStorage.setItem('visited','return');greet.onclick=()=>{output.textContent='Hello '+who.value;console.log(output.textContent)}</script>`);
});

app.listen(0, "127.0.0.1");

await once(app, "listening");

const address = app.address();

assert(address && !Predicate.isString(address));

const site = "http://127.0.0.1:" + address.port;

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
cat >/dev/null
exec "${process.execPath}" "${resolve("tests/browser-client.ts")}" "$@"
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1470, height: 940 } });

await traceJourney(page);

page.setDefaultTimeout(10000);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = (name: string) => button(name).click();

  const field = (name: string) =>
    page.getByRole("textbox", { name, exact: true });

  const see = (text: string) =>
    page.getByText(text, { exact: true }).first().waitFor();

  const message = field("Message");
  const bar = field("Browser address");

  const expectAddress = (value: string) =>
    page.waitForFunction(
      (expected) =>
        document.querySelector<HTMLInputElement>(
          '[aria-label="Browser address"]',
        )?.value === expected,
      value,
    );

  const selection = () =>
    page.evaluate(() => {
      const el = document.activeElement;

      if (el instanceof HTMLInputElement)
        return el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
    });

  const goto = async (value: string) => {
    const input = field("Browser address");
    await input.fill(value);
    await input.press("Enter");
  };

  const submit = async (value: string) => {
    await message.fill(value);
    await click("Send request");
  };

  const signal = (key: string) => writeFileSync(join(home, key), "yes");

  const wait = async (key: string) => {
    for (let i = 0; i < 150; i++) {
      if (existsSync(join(home, key))) return;
      await delay(50);
    }

    assert.fail("No agent signal for " + key);
  };

  assert.equal(
    (await fetch(url + "/api/browser", { method: "POST" })).status,
    403,
  );
  assert.equal(
    (
      await fetch(url + "/api/agent-browser", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Factory-Code": "1" },
        body: JSON.stringify(BrowserAction.cases.Status.make({})),
      })
    ).status,
    403,
  );
  await page.goto(url);
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  await submit("Try this browser");
  await see("Browser tools off");
  await click("Toggle terminal");
  await page.locator(".shell-screen[data-connected=true]").waitFor();
  await page.keyboard.type("echo " + site + "/next");
  await page.keyboard.press("Enter");

  const printed = page
    .locator(".xterm-rows")
    .getByText(site + "/next", { exact: true })
    .last();

  await printed.waitFor();
  const mac = await page.evaluate(() => navigator.platform.startsWith("Mac"));

  for (const action of ["toolbar", "menu"]) {
    await page.locator(".xterm-helper-textarea").focus();
    await page.keyboard.press(mac ? "Meta+a" : "Control+Shift+a");

    if (action === "menu") {
      await page.keyboard.press("Shift+F10");
      await page.getByRole("menuitem", { name: "Add to chat" }).click();
    } else await click("Add selection to message");

    await message.filter({ hasText: "Terminal · Shell 1" }).waitFor();
    assert((await message.innerText()).includes(site + "/next"));
    await message.fill("");
  }

  const link = await printed.boundingBox();
  assert(link);
  await page.mouse.move(link.x + 20, link.y + link.height / 2);
  await page.mouse.click(link.x + 20, link.y + link.height / 2);
  await button("Next").waitFor();
  await click("Close Next");
  await click("Hide browser");
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.press(mac ? "Meta+Shift+]" : "Control+Alt+]");
  await page.getByRole("button", { name: "Shell 2", pressed: true }).waitFor();
  await click("Toggle terminal");
  await page.keyboard.press("Control+Alt+r");
  await goto(url);
  await page.getByText(/workspace cannot preview itself/).waitFor();
  await goto("file:///etc/hosts");
  await page.getByText(/Use an HTTP or HTTPS address/).waitFor();
  await click(site);
  const canvas = page.locator(".preview-screen canvas");
  await canvas.waitFor();
  await button("Playground").waitFor();
  await canvas.focus();
  await page.keyboard.press(mac ? "Meta+l" : "Control+l");
  assert.equal(await selection(), site + "/");
  await page.keyboard.type("unsent address");
  await page.evaluate(() => {
    let value = "";
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          value = text;
        },
        readText: async () => value,
      },
    });
  });
  await click("Copy page URL");
  await button("Page URL copied").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    site + "/",
  );
  await bar.click();
  assert.equal(await selection(), "unsent address");
  await page.keyboard.press("Escape");
  await expectAddress(site + "/");
  await click("Browser console");
  await page.getByText(/log · Playground ready/).waitFor();

  const point = async (y: number) => {
    await canvas.waitFor();
    const box = await canvas.boundingBox();
    assert(box);
    await canvas.click({ position: { x: box.width / 2, y: box.height * y } });
  };

  await point(0.425);
  await page.keyboard.type("Ada");
  await point(0.5);
  await page.getByText(/Hello Ada/).waitFor();
  await click("Browser console");

  if (process.env.PREVIEW_SCREENSHOT)
    await page.screenshot({ path: process.env.PREVIEW_SCREENSHOT });
  await click("Browser settings");
  await field("Browser profile").fill("fixture");
  await click("save profile");
  await page.getByText("Profile fixture saved.", { exact: true }).waitFor();
  await click("125%");
  await click("100%");
  await click("Browser settings");
  await click("Select region");
  await field("Region annotation").press("Escape");
  await field("Region annotation").waitFor({ state: "hidden" });
  await click("Select region");
  await field("Region annotation").fill("Feedback");
  await canvas.waitFor();
  const box = await canvas.boundingBox();
  assert(box);
  await page.mouse.move(box.x + 34, box.y + 55);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 180, { steps: 4 });
  await page.mouse.up();
  await page.getByRole("button", { name: /^Remove region-.*png/ }).click();
  await click("Pick element to comment");
  await point(0.5);
  await field("Review comment").fill("Increase contrast");
  await click("Add to message");
  assert.match(
    await message.innerText(),
    /Review Browser http:[\s\S]+button#greet[\s\S]+Increase contrast/,
  );
  await click("Phone viewport");
  await see("390 × 844");
  await click("Rotate viewport");
  await see("844 × 390");
  await click("Use dark theme");
  await button("Use light theme").waitFor();
  await click("Desktop viewport");
  await see("1280 × 800");
  await bar.press(mac ? "Meta+f" : "Control+f");
  await field("Search this page").fill("Greet");
  await field("Search this page").press("Shift+Enter");
  await see("Match selected");
  await page.keyboard.press(mac ? "Meta+f" : "Control+f");
  assert.equal(await selection(), "Greet");
  await page.keyboard.press("Escape");
  await field("Search this page").waitFor({ state: "hidden" });
  assert(await canvas.evaluate((el) => el === document.activeElement));
  await click("Find on page");
  await click("Next match");
  await see("Match selected");
  await click("Close browser tools");
  await click("Accessibility tree");
  await page
    .locator(".preview-drawer")
    .getByText(/textbox "Name"/)
    .waitFor();
  await click("Close browser tools");
  const png = page.waitForEvent("download");
  await click("Save screenshot");
  assert.equal(
    readFileSync(await (await png).path()).toString("hex", 0, 8),
    "89504e470d0a1a0a",
  );
  await click("Record browser");
  await point(0.5);
  await delay(650);
  const webm = page.waitForEvent("download");
  await click("Stop and save recording");
  assert.equal(
    readFileSync(await (await webm).path()).toString("hex", 0, 4),
    "1a45dfa3",
  );
  await goto(site + "/next");
  await button("Next").waitFor();
  await click("Go back");
  await button("Playground").waitFor();
  await click("New browser tab");
  await bar.fill("discard me");
  await bar.press("Escape");
  await canvas.waitFor();
  await expectAddress(site + "/");
  await click("New browser tab");
  await goto(site + "/next");
  await button("Next").waitFor();
  await button("Next").press("ArrowLeft");
  await page
    .getByRole("button", { name: "Playground", pressed: true })
    .waitFor();
  await expectAddress(site + "/");
  await page.keyboard.press("End");
  await page.getByRole("button", { name: "Next", pressed: true }).waitFor();
  await expectAddress(site + "/next");
  await click("Close Next");
  await click("Hide browser");
  await page.keyboard.press("Control+Alt+r");
  await canvas.waitFor();
  await click("Agent access off");
  await click("Allow agent access");
  await button("Revoke access").waitFor();
  signal("enabled");
  await submit("Verify the browser");
  await wait("take");
  await button("Take control").waitFor();
  assert(await field("Browser address").isDisabled());
  await canvas.press(mac ? "Meta+f" : "Control+f");
  assert.equal(await field("Search this page").count(), 0);
  await click("Take control");
  await button("Release control").waitFor();
  signal("take-go");
  await wait("resume");
  await click("Release control");
  await button("Take control").waitFor();
  signal("resume-go");
  await wait("revoke");
  await click("Revoke access");
  await button("Agent access off").waitFor();
  signal("revoke-go");
  await see("Agent browser access verified");
  await page.getByRole("button", { name: /Fix duplicate todos/ }).click();
  await page.keyboard.press("Control+Alt+r");
  await see("Open a page");
  await goto(site);
  await canvas.waitFor();
  await click("Browser console");
  await page.getByText(/Playground ready fresh/).waitFor();
  await page.getByRole("button", { name: /Try this browser/ }).click();
  await canvas.waitFor();
  await click("Reload page");
  await click("Browser console");
  await page.getByText(/Playground ready return/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Toggle right panel");
  await button("Reset browser").waitFor();
  assert(
    await page
      .locator(".thread-browser")
      .evaluate((panel) => panel.scrollWidth <= panel.clientWidth),
  );
  await click("Reset browser");
  await click("Clear browser data");
  await see("Open a page");
  assert.deepEqual(errors, []);
  console.log(
    "Thread browser, annotations, capture, shared MCP and user control passed",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  throw e;
} finally {
  await browser.close();
  server.kill();

  if (server.exitCode === null) await once(server, "exit");
  app.close();
  rmSync(home, { recursive: true, force: true });
}
