import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { once } from "node:events";
import {
  mkdtempSync,
  writeFileSync,
  readdirSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { inventory } from "./databaseFixture.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-db-"));

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: { ...process.env, FACTORY_CODE_HOME: home, FACTORY_CODE_PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 890 } });

await traceJourney(page);

const errors: string[] = [];

page.setDefaultTimeout(7500);

page.on("pageerror", (error) => errors.push(error.message));

page.on("console", (c) => {
  if (c.type() === "error") errors.push(c.text().slice(0, 200));

  if (process.env.DATABASE_SHOTS) console.log(c.type(), c.text().slice(0, 150));
});

page.on("dialog", (dialog) => {
  errors.push(dialog.message());
  void dialog.dismiss();
});

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();

const panel = page.getByRole("region", { name: "SQLite preview" });
const picker = panel.getByRole("button", { name: "Table", exact: true });
const filter = panel.getByRole("searchbox", { name: "Filter rows" });
const table = panel.getByRole("table");
const ready = () => panel.locator(".db-grid[aria-busy=false]").waitFor();
const cell = (name: string) => table.getByRole("cell", { name, exact: true });

async function screenshot(name: string) {
  if (process.env.DATABASE_SHOTS)
    await page.screenshot({
      path: join(process.env.DATABASE_SHOTS, name + ".png"),
    });
}

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(url);
  await click("Approve & continue");
  await page.getByText("Run completed", { exact: true }).waitFor();
  const worktrees = join(home, "worktrees");
  const cwd = join(worktrees, readdirSync(worktrees)[0]);
  const path = join(cwd, "catalog.sqlite");
  const bytes = inventory(path);
  const broken = join(cwd, "broken.db");
  writeFileSync(broken, bytes.subarray(0, 128));
  const wal = Buffer.from(bytes);
  wal[18] = wal[19] = 2;
  writeFileSync(join(cwd, "sales.sqlite3"), wal);
  await click("Toggle thread details");
  await click("Browse files");

  const worker = page.waitForResponse((r) =>
    r.url().includes("/assets/sqliteWorker-"),
  );

  await click("Open catalog.sqlite");
  await panel.getByText("1–50 of 106", { exact: true }).waitFor();
  assert.match(
    (await worker).headers()["content-security-policy"],
    /wasm-unsafe-eval/,
  );
  const headers = (await fetch(url)).headers;
  assert.ok(
    !headers.get("content-security-policy")?.includes("wasm-unsafe-eval"),
  );
  await picker.press("Enter");
  assert.equal(await panel.getByRole("option").count(), 4);
  await page.keyboard.press("Escape");
  await panel.getByRole("listbox").waitFor({ state: "hidden" });
  assert.deepEqual(await table.locator("thead th").allTextContents(), [
    "id",
    "item",
    "quantity",
    "price",
    "total",
    "remaining",
  ]);
  assert.deepEqual(
    await table.locator("tbody tr").first().locator("td").allTextContents(),
    ["1", "Gala apple", "1", "7", "7", "119"],
  );
  await screenshot("orders");
  await click("Next rows");
  await panel.getByText("51–100 of 106").waitFor();
  await click("Next rows");
  await panel.getByText("101–106 of 106").waitFor();
  assert.equal(await table.locator("tbody tr").count(), 6);
  assert.equal(await button("Next rows").getAttribute("aria-disabled"), "true");
  await click("Previous rows");
  await panel.getByText("51–100 of 106").waitFor();
  await click("Sort by quantity");
  await ready();
  await click("Sort by quantity");
  await ready();
  assert.equal(await table.locator("tbody td").first().innerText(), "106");
  await page.keyboard.press("ControlOrMeta+f");
  assert.ok(await filter.evaluate((e) => document.activeElement === e));
  await filter.fill("apple");
  await filter.fill("summer CITRUS");
  await panel.getByText("1–1 of 1", { exact: true }).waitFor();
  await cell("Summer citrus").waitFor();
  assert.equal(await table.locator("tbody tr").count(), 1);
  await filter.fill("none found");
  await panel.getByText("No matching rows").waitFor();
  await picker.focus();
  const originalPicker = await picker.elementHandle();
  await picker.press("Enter");
  await panel.getByRole("option", { name: "seasonal (0 rows)" }).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await cell("9223372036854775807").waitFor();
  assert.ok(await picker.evaluate((e) => document.activeElement === e));
  assert.ok(
    await originalPicker?.evaluate(
      (el) => el.isConnected && document.activeElement === el,
    ),
  );
  assert.equal(await filter.inputValue(), "");
  await cell("[blob: 3 bytes]").waitFor();
  assert.equal(await cell("NULL").count(), 2);
  assert.equal(await table.locator("td.db-special").count(), 2);
  await click("Copy page as TSV");
  await panel.getByText("Page copied").waitFor();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(text.includes("'=1+1\t9223372036854775807\t[blob: 3 bytes]"));
  const csv = page.waitForEvent("download");
  await click("Export page as CSV");
  const outputCsv = readFileSync(await (await csv).path(), "utf8");
  assert.ok(outputCsv.includes('"field, report"'));
  await picker.click();
  await panel.getByRole("option", { name: "seasonal (0 rows)" }).click();
  await panel.getByText("This table is empty.").waitFor();
  await picker.click();
  await panel.getByRole("option", { name: "wide (1 row)" }).click();
  await panel.getByText("Columns 1–50 of 53").waitFor();
  await click("Next columns");
  await cell("4253").waitFor();
  assert.equal(await table.locator("thead th").count(), 3);
  await click("Previous columns");
  await panel.getByText("Columns 1–50 of 53").waitFor();
  const download = page.waitForEvent("download");
  await click("Download database");
  assert.deepEqual(readFileSync(await (await download).path()), bytes);
  assert.deepEqual(readFileSync(path), bytes);
  await click("Open broken.db");
  await panel.getByRole("alert").waitFor();
  writeFileSync(broken, bytes);
  await click("Try again");
  await cell("Gala apple").first().waitFor();
  await click("Open sales.sqlite3");
  await panel.getByText(/write-ahead log/).waitFor();
  await page.keyboard.press("Control+Shift+n");
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "inventory.snapshot",
    mimeType: "application/octet-stream",
    buffer: bytes,
  });
  await click("Preview inventory.snapshot");
  await picker.waitFor();
  await page.setViewportSize({ width: 410, height: 790 });
  await filter.fill("citrus");
  await cell("Summer citrus").waitFor();
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  assert.ok(
    await panel
      .locator(".db-grid")
      .evaluate((el) => el.scrollWidth > el.clientWidth),
  );
  await screenshot("phone");
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() =>
      JSON.stringify(localStorage).includes("Summer citrus"),
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "SQLite file and attachment previews, generated columns, paging, table focus, sort, filter, exact values, exports, read-only snapshot and retry passed.",
  );
} catch (e) {
  await captureFailure(browser);
  await screenshot("error");
  console.error((await page.locator("body").innerText()).slice(-800), errors);
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
