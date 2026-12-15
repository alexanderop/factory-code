import { entry } from "../server/features/runs/events.ts";
import { runFixture } from "./fixtureWorkspace.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { once } from "node:events";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample } from "./example.ts";
import { inspect } from "../server/adapters/workspace.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-groups-"));
const db = openStore(home, []);
const root = initExample(home);

db.put(inspect("fixture", root, true));

const now = Date.now();

const messages = new Map([
  [
    "Bravo",
    [
      entry("", "request", "Check the invoice export first"),
      entry("", "result", "Checked the CSV file."),
      ...Array.from({ length: 18 }, (_, index) =>
        entry("", "request", "Next step " + index),
      ),
    ],
  ],
  ["Charlie", [entry("", "result", "The invoice export is ready.")]],
]);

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
    project: "fixture",
    branch: "topic-" + i,
    base: "",
    model: "",
    provider: "example",
    entries: messages.get(title) ?? [],
    factory: chatFactory("codex"),
    diff: "",
    stage: "",
  });

for (let i = 1; i <= 12; i++)
  db.save({
    ...db.get("t0"),
    title: "History entry " + i,
    id: "past-" + i,
    updated: now - 100 + i,
    created: now - 100 + i,
    organization: { group: "History", pinned: false, settled: true },
  });

db.close();

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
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
  const rail = page.getByRole("complementary");
  const settled = button("Settled (12)");

  async function assertVisible(name: string) {
    const visible = await row(name).evaluate((item) => {
      const { left, top, width, height } = item.getBoundingClientRect();

      return item.contains(
        document.elementFromPoint(left + width / 2, top + height / 2),
      );
    });

    assert.ok(visible, name + " should be in view without scrolling");
  }

  async function assertSettledAboveFooter() {
    const bottom = await settled.boundingBox();
    const footer = await button("Settings").boundingBox();
    assert.ok(bottom && footer);
    const gap = footer.y - (bottom.y + bottom.height);
    assert.ok(
      gap >= 0 && gap < 12,
      `Gap between Settled and Settings is ${gap}px`,
    );
  }

  await page.goto(url);
  await settled.waitFor();
  assert.equal(await settled.getAttribute("aria-expanded"), "false");
  assert.equal(await row("History entry").count(), 0);
  await assertSettledAboveFooter();
  await page.setViewportSize({ width: 1280, height: 400 });
  await row("Echo").scrollIntoViewIfNeeded();
  await assertSettledAboveFooter();
  await page.keyboard.press("Control+5");
  await row("Echo").and(page.locator('[aria-current="true"]')).waitFor();
  await page.keyboard.press("Control+1");
  await row("Alpha").and(page.locator('[aria-current="true"]')).waitFor();
  await assertVisible("Alpha");
  await page.setViewportSize({ width: 1280, height: 720 });
  await click("Hide sidebar");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Show sidebar");
  await row("Alpha").waitFor();
  await page.setViewportSize({ width: 1280, height: 720 });
  await click("Show sidebar");
  await row("Alpha").waitFor();
  const search = rail.getByRole("combobox", { name: "Search threads" });
  await search.fill("missing-thread-xyz");
  await rail.getByText("No matching threads").waitFor();
  await search.press("Escape");
  await settled.waitFor();
  assert.equal(await search.inputValue(), "");
  const find = page.getByRole("textbox", { name: "Find in thread" });
  await search.fill('"invoice export"');
  await rail
    .getByRole("option", { name: /Bravo.*You.*invoice export/ })
    .click();
  await find.waitFor();
  assert.equal(await find.inputValue(), "invoice export");
  const hit = page.locator(".activity-match .activity-term");
  await hit.waitFor();
  assert.equal(await hit.textContent(), "invoice export");
  assert.ok(
    await hit.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const feed = el.closest(".feed")!.getBoundingClientRect();

      return rect.top >= feed.top && rect.bottom <= feed.bottom;
    }),
  );
  assert.ok(await find.evaluate((el) => document.activeElement === el));
  await find.press("Escape");
  await find.waitFor({ state: "hidden" });

  await page.keyboard.press("Control+f");
  const dialog = page.getByRole("dialog");

  const query = dialog.getByRole("textbox", {
    name: "Search threads and messages",
  });

  await query.fill("invoice export");
  await dialog
    .getByRole("button", { name: /Charlie.*Agent.*invoice export/ })
    .waitFor();

  if (process.env.FACTORY_SHOTS) {
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "search.png"),
    });
  }

  await page.setViewportSize({ width: 390, height: 844 });

  if (process.env.FACTORY_SHOTS) {
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "search-mobile.png"),
    });
  }

  await page.setViewportSize({ width: 1280, height: 720 });

  await query.press("ArrowDown");
  await query.press("Enter");
  await find.waitFor();
  assert.equal(await row("Charlie").getAttribute("aria-current"), "true");
  assert.equal(await find.inputValue(), "invoice export");
  await find.press("Escape");
  await page.keyboard.press("Control+Alt+h");
  const historySearch = dialog.getByRole("textbox", { name: "Filter history" });
  await historySearch.waitFor();
  assert.equal(
    await historySearch.getAttribute("aria-activedescendant"),
    "thread-0",
  );
  await historySearch.fill("invoice");
  await historySearch.press("ArrowDown");
  await historySearch.fill("invoice export");
  await historySearch.press("Enter");
  await find.waitFor();
  assert.equal(await row("Bravo").getAttribute("aria-current"), "true");
  await find.press("Escape");
  await page.keyboard.press("Control+k");

  const palette = dialog.getByRole("textbox", {
    name: "Search commands and threads",
  });

  await palette.fill('"CSV file"');
  await dialog
    .getByRole("button", { name: "Bravo" })
    .getByText("CSV file")
    .waitFor();
  await palette.press("Enter");
  await find.waitFor();
  assert.equal(await find.inputValue(), "CSV file");
  await find.press("Escape");
  await search.fill("history");
  await rail
    .getByRole("option", { selected: true, name: /History entry 1 / })
    .waitFor();
  await search.press("ArrowDown");
  await rail
    .getByRole("option", { selected: true, name: /History entry 2 / })
    .waitFor();
  await search.press("Enter");
  await settled.waitFor();
  assert.equal(await search.inputValue(), "");
  await settled.getByText("History entry 2", { exact: true }).waitFor();
  assert.equal(await settled.getAttribute("aria-expanded"), "false");
  await settled.click();
  assert.equal(
    await row("History entry 2 ").getAttribute("aria-current"),
    "true",
  );
  await row("Alpha").waitFor();
  const above = await row("Alpha").boundingBox();
  const expanded = await settled.boundingBox();
  const below = await row("History entry 1 ").boundingBox();
  assert.ok(
    above && expanded && below && above.y < expanded.y && expanded.y < below.y,
  );
  await page.reload();
  await row("History entry 2 ").waitFor();
  assert.equal(await settled.getAttribute("aria-expanded"), "true");
  await settled.click();
  await row("History entry 2 ").waitFor({ state: "hidden" });
  assert.equal(await row("History entry").count(), 0);
  await search.fill('"History entry 12"');
  await search.press("Enter");
  await settled.getByText("History entry 12", { exact: true }).waitFor();
  await settled.click();
  await row("History entry 12 ").waitFor();
  await assertVisible("History entry 12 ");
  await settled.click();
  await row("Alpha").click();
  assert.equal(await settled.getAttribute("aria-description"), null);
  await row("Alpha").click({ modifiers: ["ControlOrMeta"] });
  await row("Charlie").click({ modifiers: ["Shift"] });
  await button("Organize selected (3)").waitFor();
  await row("Bravo").click({ button: "right" });
  await name.fill("Release");
  await click("Save group (3)");
  const release = heading(/Active · Release/);
  await release.waitFor();
  await release.getByRole("button").click();
  await row("Bravo").waitFor({ state: "hidden" });
  await row("Alpha").waitFor();
  await page.reload();
  await release.waitFor();
  assert.equal(
    await release.getByRole("button").getAttribute("aria-expanded"),
    "false",
  );
  await release.getByRole("button").click();
  await row("Bravo").waitFor();
  await row("Delta").dragTo(release);
  await click("Group actions for Active · Release");
  await button("Pin group (4)").waitFor();
  await name.fill("Review");
  await click("Rename group (4)");
  const review = heading(/Active · Review/);
  await review.click({ button: "right" });
  await click("Pin group (4)");
  await click("Group actions for Pinned · Review");
  await click("Snooze group (4)");
  await click("Indefinitely");
  await click("Snoozed (4)");
  await row("Alpha").waitFor();
  await page.setViewportSize({ width: 1280, height: 400 });
  await assertSettledAboveFooter();
  await page.setViewportSize({ width: 1280, height: 720 });
  await settled.click();
  await rail
    .getByRole("button", { name: "Settled (12)", expanded: true })
    .waitFor();
  const snoozedRow = rail.getByRole("group", { name: "Alpha", exact: true });
  const firstSnoozed = await snoozedRow.boundingBox();
  const lower = await settled.boundingBox();
  assert.ok(
    firstSnoozed && lower && firstSnoozed.y + firstSnoozed.height <= lower.y,
  );
  await settled.click();
  await rail
    .getByRole("button", { name: "Settled (12)", expanded: false })
    .waitFor();
  await click("Group actions for Snoozed · Review");
  await click("Wake group (4)");
  await click("Group actions for Pinned · Review");
  await click("Unpin group (4)");
  await review.waitFor();
  await page.keyboard.press("Control+z");
  await click("Group actions for Pinned · Review");
  await click("Settle group (4)");
  await click("Settled (16)");
  await heading(/Settled · Review/).waitFor();
  await click("Undo");
  await click("Group actions for Pinned · Review");
  await click("Ungroup (4)");
  await heading(/^Pinned\s*4/).waitFor();

  for (const thread of ["Alpha", "Bravo"]) {
    await row(thread).click({ button: "right" });
    await click("Archive selection (1)");
    await row(thread).waitFor({ state: "hidden" });
  }

  await page.getByText("Archived · 2 threads", { exact: true }).waitFor();
  await click("Undo");
  await row("Bravo").waitFor();
  await row("Alpha").waitFor();
  await row("Echo").click({ button: "right" });
  await click("Settle selection (1)");
  await button("Undo").waitFor();
  await button("Undo").waitFor({ state: "hidden", timeout: 7500 });
  await page.keyboard.press("Control+z");
  await button("Settled (13)").waitFor();
  await row("Alpha").click({ modifiers: ["ControlOrMeta"] });
  await row("Bravo").click({ modifiers: ["ControlOrMeta"] });
  await click("Organize selected (2)");
  await name.fill("Launch");
  await click("Save group (2)");

  const newThread = page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true });

  await newThread.click();
  const field = page.getByRole("textbox", { name: "Message", exact: true });
  await field.fill("Regular draft");
  await click("Group actions for Pinned · Launch");
  await click("New thread in group · todo-app");
  await page.getByText("New thread in Launch", { exact: true }).waitFor();
  await field.fill("Release draft");
  await page.reload();
  await page.getByText("New thread in Launch", { exact: true }).waitFor();
  await field.getByText("Release draft", { exact: true }).waitFor();
  await newThread.click();
  await field.getByText("Regular draft", { exact: true }).waitFor();
  await click("Group actions for Pinned · Launch");
  await click("New thread in group · todo-app");
  await field.getByText("Release draft", { exact: true }).waitFor();
  await runFixture(url, "Launch");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /Fix duplicate todos/ })
    .click();
  await heading(/Active · Launch/).waitFor();
  await button("Approve & continue").waitFor();
  await click("Group actions for Active · Launch");
  assert.equal(
    await page
      .getByRole("button", { name: /Settle group|Snooze group/ })
      .count(),
    0,
  );
  await click("Close");
  await click("Reject");
  await page
    .getByText("Local demo · Cancelled", { exact: true })
    .first()
    .waitFor();
  const history = heading(/Settled · History/);
  await history.getByRole("button", { expanded: true }).waitFor();
  await row("History entry 10").waitFor();
  assert.equal(await row("History entry 11").count(), 0);
  await click("Show more in Settled · History");
  await row("History entry 12").waitFor();

  const working = page.getByRole("switch", { name: "Working section" });

  const folders = page.getByRole("switch", {
    name: "Group active threads by project",
  });

  await click("Settings");
  await click("Threads");
  assert.equal(await working.isChecked(), true);
  await working.click();
  await folders.click();
  assert.equal(await working.isEnabled(), false);
  await click("Close");
  const folder = heading(/Active · todo-app/);
  await folder.getByRole("button").click();
  await folder.getByRole("button", { expanded: false }).waitFor();
  await page.reload();
  await folder.waitFor();
  assert.equal(
    await folder.getByRole("button").getAttribute("aria-expanded"),
    "false",
  );
  await heading(/Pinned · Launch/).waitFor();
  assert.equal(await button("Group actions for Active · todo-app").count(), 0);
  await click("Settings");
  await click("Threads");
  assert.equal(await folders.isChecked(), true);
  await folders.click();
  assert.equal(await working.isChecked(), false);
  await working.click();
  await click("Close");
  await heading(/Active · Launch/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Project folders, Working preferences, settled pagination, groups, drag, snooze, undo, isolated drafts and approval protection passed.",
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
