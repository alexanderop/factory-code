import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { once } from "node:events";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample, inspect } from "../server/adapters/workspace.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-arrange-"));
const db = openStore(home, []);
const root = initExample(home);

db.put(inspect("example", root, true));

const now = Date.now();

for (const [i, title] of [
  "Alpha",
  "Bravo",
  "Charlie",
  "Delta",
  "Echo",
].entries())
  db.save({
    title,
    id: "t" + i,
    created: now - i,
    updated: now - i,
    status: "completed",
    archived: false,
    cwd: root,
    project: "example",
    branch: "topic-" + i,
    base: "",
    model: "",
    provider: "example",
    entries: [],
    factory: chatFactory("codex"),
    diff: "",
    stage: "",
  });

for (const [i, title] of ["Later", "Tomorrow"].entries()) {
  db.save({
    ...db.get("t0"),
    title,
    id: "s" + i,
    updated: now - 50 - i,
    triage: {
      snooze: { until: null, running: false, after: 0 },
      reason: "",
      never: false,
      resumed: 0,
      woke: 0,
    },
  });
}

db.close();

const server = spawn(process.execPath, ["server/main.ts"], {
  env: { ...process.env, FACTORY_CODE_HOME: home, FACTORY_CODE_PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const page = await browser.newPage();

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

page.setDefaultTimeout(5000);

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = (name: string) => button(name).click();

  const row = (name: string) =>
    page
      .getByRole("complementary")
      .getByRole("button", { name: new RegExp(name) });

  const heading = (name: RegExp) => page.getByRole("heading", { name });
  const name = page.getByRole("textbox", { name: "Group name" });
  await page.goto(url);
  const rail = page.getByRole("complementary");

  const block = (title: string) =>
    rail.getByRole("group", { name: title, exact: true });

  const other = await browser.newPage();
  await other.goto(url);

  const order = async (titles: string[], tab = page) => {
    await tab.waitForFunction(
      (expected) =>
        Array.from(document.querySelectorAll(".sidebar-row"), (r) =>
          r.getAttribute("aria-label"),
        ).join("|") === expected,
      titles.join("|"),
      { timeout: 4000 },
    );
  };

  const initial = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];
  const moved = ["Alpha", "Delta", "Bravo", "Charlie", "Echo"];
  await order(initial);
  await row("Delta").dragTo(row("Bravo"), { targetPosition: { x: 50, y: 5 } });
  await order(moved);
  await order(moved, other);
  await other.close();
  await page.reload();
  await order(moved);
  await row("Delta").click({ button: "right" });
  await click("Move down");
  await order(["Alpha", "Bravo", "Delta", "Charlie", "Echo"]);
  await click("Undo");
  await order(moved);

  await page.setViewportSize({ width: 390, height: 840 });
  await click("Show sidebar");
  await click("Filter threads");
  await click("Arrange threads");
  await block("Delta").getByRole("button", { name: "Move up" }).click();
  await order(["Delta", "Alpha", "Bravo", "Charlie", "Echo"]);
  await click("Done");
  await page.setViewportSize({ width: 1350, height: 950 });
  await click("Undo");
  await order(moved);

  async function drop(title: string, destination: string) {
    const from = await row(title).boundingBox();
    assert.ok(from);
    await page.mouse.move(from.x + 50, from.y + 30);
    await page.mouse.down();
    await page.mouse.move(from.x + 64, from.y + 40, { steps: 4 });

    const area = page
      .getByText(destination, { exact: true })
      .filter({ visible: true })
      .last();

    await area.waitFor();
    const box = await area.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 10, box.y + 10, { steps: 5 });
    await page.mouse.move(box.x + 12, box.y + 11);
    await page.mouse.up();
  }

  await row("Charlie").click({ modifiers: ["ControlOrMeta"] });
  await row("Alpha").click({ modifiers: ["ControlOrMeta"] });
  await button("Organize selected (2)").waitFor();
  await drop("Alpha", "Pinned");
  await heading(/^Pinned\s*2/).waitFor();
  await order(["Alpha", "Charlie", "Delta", "Bravo", "Echo"]);
  await page.getByText("Moved · 2 threads", { exact: true }).waitFor();
  await click("Undo");
  await order(moved);
  await drop("Echo", "Pinned");
  await heading(/^Pinned/).waitFor();
  await order(["Echo", ...moved.slice(0, -1)]);
  await row("Bravo").dragTo(row("Echo"), { targetPosition: { x: 50, y: 5 } });
  await heading(/^Pinned\s*2/).waitFor();
  await order(["Bravo", "Echo", "Alpha", "Delta", "Charlie"]);
  await drop("Bravo", "Settled");
  await heading(/^Settled/).waitFor();
  await drop("Bravo", "Active");
  await heading(/^Settled/).waitFor({ state: "hidden" });
  await order(["Echo", "Bravo", "Alpha", "Delta", "Charlie"]);

  async function dragRange(
    title: string,
    until: string,
    label: string,
    cancel = false,
  ) {
    await block(title).hover();

    const start = await block(title)
      .getByRole("button", { name: label, exact: true })
      .boundingBox();

    const end = await block(until).boundingBox();
    assert.ok(start && end);
    await page.mouse.move(start.x + 10, start.y + 12);
    await page.mouse.down();
    await page.mouse.move(start.x + 10, end.y + 24, { steps: 8 });
    await page.locator(".swept").nth(1).waitFor();

    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
  }

  await dragRange("Bravo", "Delta", "Settle", true);
  assert.equal(await heading(/^Settled/).count(), 0);
  await dragRange("Bravo", "Delta", "Settle");
  await heading(/^Settled\s*3/).waitFor();
  await page.getByText("Settled · 3 threads", { exact: true }).waitFor();
  await order(["Echo", "Charlie", "Alpha", "Bravo", "Delta"]);
  await dragRange("Delta", "Alpha", "Reopen");
  await heading(/^Settled/).waitFor({ state: "hidden" });
  await click("Undo");
  await heading(/^Settled\s*3/).waitFor();
  await dragRange("Alpha", "Delta", "Reopen");
  await heading(/^Settled/).waitFor({ state: "hidden" });

  await click("Snoozed (2)");
  await dragRange("Tomorrow", "Later", "Wake");
  await block("Later").waitFor({ state: "hidden" });
  await click("Clear filters");
  await block("Tomorrow").waitFor();
  await block("Later").hover();
  await block("Later").getByRole("button", { name: "Settle" }).click();
  await heading(/^Settled\s*1/).waitFor();
  await click("Undo");
  await heading(/^Settled/).waitFor({ state: "hidden" });

  async function create(group: string, thread: string) {
    await row(thread).click({ button: "right" });
    await name.fill(group);
    await click("Save group (1)");
    await heading(new RegExp("Active · " + group)).waitFor();
  }

  await create("Release", "Bravo");
  await create("Review", "Charlie");
  const release = heading(/Active · Release/);
  const review = heading(/Active · Review/);
  await review.dragTo(release, { targetPosition: { x: 48, y: 2 } });
  await order([
    "Echo",
    "Charlie",
    "Bravo",
    "Alpha",
    "Delta",
    "Later",
    "Tomorrow",
  ]);
  await row("Delta").dragTo(row("Charlie"), {
    targetPosition: { x: 50, y: 5 },
  });
  await order([
    "Echo",
    "Delta",
    "Charlie",
    "Bravo",
    "Alpha",
    "Later",
    "Tomorrow",
  ]);
  await row("Delta").dragTo(row("Alpha"), { targetPosition: { x: 50, y: 60 } });
  await order([
    "Echo",
    "Charlie",
    "Bravo",
    "Alpha",
    "Delta",
    "Later",
    "Tomorrow",
  ]);
  await page.reload();
  await order([
    "Echo",
    "Charlie",
    "Bravo",
    "Alpha",
    "Delta",
    "Later",
    "Tomorrow",
  ]);
  const handle = page.getByRole("separator", { name: "Resize sidebar" });

  const expectWidth = async (width: number) => {
    await page.waitForFunction(
      (px) =>
        Math.round(
          document.querySelector(".sidebar")?.getBoundingClientRect().width ??
            0,
        ) === px,
      width,
      { timeout: 3500 },
    );
    assert.equal(await handle.getAttribute("aria-valuenow"), String(width));
  };

  async function resize(delta: number, cancel = false) {
    const start = await handle.boundingBox();
    assert.ok(start);
    const x = start.x + 4;
    await page.mouse.move(x, 300);
    await page.mouse.down();
    await page.mouse.move(x + delta, 300, { steps: 10 });

    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
  }

  await expectWidth(270);
  await resize(88);
  await expectWidth(358);
  await resize(-50, true);
  await expectWidth(358);
  await page.reload();
  await expectWidth(358);
  await handle.press("ArrowRight");
  await expectWidth(374);
  await resize(-205);
  await expectWidth(0);
  await handle.click();
  await expectWidth(374);
  await handle.press("Enter");
  await expectWidth(0);
  await resize(311);
  await expectWidth(311);
  await handle.press("End");
  await expectWidth(710);
  await page.setViewportSize({ width: 980, height: 850 });
  await expectWidth(340);
  await handle.dblclick();
  await expectWidth(225);
  await rail
    .getByRole("button", { name: "New thread", exact: true })
    .click({ trial: true });
  await page.setViewportSize({ width: 1350, height: 950 });
  await expectWidth(270);
  assert.deepEqual(errors, []);
  console.log(
    "Sidebar resizing, collapse, edge recovery, manual order, live sync, mobile arrows, section drops, sweep cancellation, settle, wake, heading and membership moves passed.",
  );
} catch (error) {
  await captureFailure(browser);
  console.error(
    (await page.locator("body").innerText()).slice(0, 1700),
    errors,
  );
  throw error;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
