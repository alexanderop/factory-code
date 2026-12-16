import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { Schema as S } from "effect";
import { chromium } from "playwright";
import { once } from "node:events";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample, promptExample } from "./example.ts";
import { inspect } from "../server/adapters/workspace.ts";
import { Action } from "../shared/contracts.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-notices-"));
const db = openStore(home, []);
const project = inspect("fixture", initExample(home), true);

db.put(project);

db.close();

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: { ...process.env, FACTORY_CODE_HOME: home, FACTORY_CODE_PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const context = await browser.newContext();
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

  const start = async () => {
    const data = Action.cases.Start.make({
      project: project.id,
      revision: project.revision,
      from: "",
      provider: "example",
      model: "",
      prompt: promptExample,
    });

    const result = await page.request.post(url + "/api/action", {
      headers: { Origin: url, "X-Factory-Code": "1" },
      data,
    });

    assert.equal(result.ok(), true, await result.text());
  };

  await context.addInitScript(() => {
    const log: string[] = [];
    const requests: string[] = [];
    const os = new Set<EventTarget>();
    Object.defineProperty(document, "hasFocus", {
      value: () => sessionStorage.getItem("mock-focus") !== "background",
    });

    class Alerts extends EventTarget {
      static get permission() {
        return sessionStorage.getItem("permission") ?? "default";
      }
      static async requestPermission() {
        requests.push("permission");

        return "denied";
      }
      constructor(title: string, options: NotificationOptions) {
        super();
        log.push(title + " · " + options.body);
        os.add(this);
      }
      close() {
        os.delete(this);
        this.dispatchEvent(new Event("close"));
      }
    }

    Object.defineProperty(window, "Notification", { value: Alerts });
    window.addEventListener("inspect-alerts", () => {
      sessionStorage.setItem(
        "alerts",
        JSON.stringify({ log, requests, open: os.size }),
      );
    });
    window.addEventListener("click-alert", () => {
      for (const notification of os)
        notification.dispatchEvent(new Event("click"));
    });
  });

  const decode = S.decodeSync(
    S.fromJsonString(
      S.Struct({
        log: S.Array(S.String),
        requests: S.Array(S.String),
        open: S.Int,
      }),
    ),
  );

  const alerts = async () =>
    decode(
      await page.evaluate(() => {
        window.dispatchEvent(new Event("inspect-alerts"));

        return sessionStorage.getItem("alerts") ?? "";
      }),
    );

  await page.goto(url);
  await click("Settings");
  await click("Notifications");
  assert.equal(await button("Off").getAttribute("aria-pressed"), "true");
  assert.deepEqual((await alerts()).requests, []);
  await click("Notifications only");
  await page.getByText(/Allow notifications in browser settings/).waitFor();
  assert.equal(await button("Off").getAttribute("aria-pressed"), "true");
  await click("Sound only");
  await page
    .getByRole("button", { name: "Sound only", pressed: true })
    .waitFor();
  await click("Test notification");
  await page.evaluate(() => sessionStorage.setItem("permission", "granted"));
  await click("Notifications only");
  await page
    .getByRole("button", { name: "Notifications only", pressed: true })
    .waitFor();
  await page.getByRole("switch", { name: "In-app notifications" }).click();
  await page
    .getByRole("switch", { name: "In-app notifications", checked: true })
    .waitFor();
  await click("Close");
  await page.reload();
  await button("Settings").waitFor();
  await start();
  await page
    .getByRole("button", { name: /Approval needed.*Open thread/ })
    .click();
  await button("Approve & continue").waitFor();
  const rail = page.getByRole("complementary");
  await rail.getByRole("button", { name: "New thread", exact: true }).click();
  await rail
    .getByRole("button", { name: /Approval.*Fix duplicate todos/ })
    .click();
  await click("Approve & continue");
  await page.getByText("Run completed", { exact: true }).waitFor();
  await button("Unread (1)").waitFor({ state: "hidden" });
  await click("Thread options");
  await click("Mark unread");
  await button("Unread (1)").waitFor();
  await rail.getByRole("img", { name: "Unread" }).waitFor();
  await click("Unread (1)");
  await page.getByRole("heading", { name: /Unread/ }).waitFor();
  await page.keyboard.press("Control+Alt+u");
  await rail.getByRole("img", { name: "Unread" }).waitFor({ state: "hidden" });
  await click("Thread options");
  await click("Mark unread");
  await button("Unread (1)").waitFor();
  await rail.getByRole("button", { name: "New thread", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Do not lose this draft");
  await page.reload();
  await button("Unread (1)").waitFor();
  await click("Next unread");
  await button("Unread (1)").waitFor({ state: "hidden" });
  assert.deepEqual((await alerts()).log, []);
  await page.evaluate(() => sessionStorage.setItem("mock-focus", "background"));
  await start();
  await page.waitForFunction(() => document.title.startsWith("(1)"));
  assert.deepEqual((await alerts()).log, [
    "Approval needed · Fix duplicate todos",
  ]);
  await page.evaluate(() => {
    sessionStorage.setItem("mock-focus", "active");
    window.dispatchEvent(new Event("click-alert"));
    window.dispatchEvent(new Event("focus"));
  });
  await button("Approve & continue").waitFor();
  assert.equal((await alerts()).open, 0);
  await page.evaluate(() => sessionStorage.setItem("mock-focus", "background"));
  await click("Approve & continue");
  await page.waitForFunction(() => document.title.startsWith("(1)"));
  await button("Unread (1)").waitFor();
  assert.deepEqual((await alerts()).log, [
    "Approval needed · Fix duplicate todos",
    "Thread completed · Fix duplicate todos",
  ]);
  const second = await context.newPage();
  await second.goto(url);
  await second.getByText("Run completed", { exact: true }).waitFor();
  await button("Unread (1)").waitFor({ state: "hidden" });
  await page.waitForFunction(() => !document.title.startsWith("("));
  assert.equal((await alerts()).open, 0);
  await second.close();
  assert.deepEqual(errors, []);
  console.log(
    "Browser alerts, denied permission, sound, in-app navigation, unread persistence, background delivery, click-through and cross-tab clearing passed.",
  );
} catch (error) {
  await captureFailure(browser);
  console.error((await page.locator("body").innerText()).slice(-1250), errors);
  throw error;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
