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
import {
  compress,
  zipFixture,
  tarFixture,
  note,
  secret,
} from "./archiveFixture.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-arc-"));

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

  if (process.env.ARCHIVE_SHOTS) console.log(c.type(), c.text().slice(0, 150));
});

page.on("dialog", (dialog) => {
  errors.push(dialog.message());
  void dialog.dismiss();
});

page.on("request", (r) => {
  if (
    r.url().includes("example.org") ||
    r.url().includes(secret) ||
    r.postData()?.includes(secret)
  )
    errors.push("Unexpected request");
});

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();
const search = page.getByRole("searchbox", { name: "Search archive" });
const panel = page.getByRole("region", { name: "Archived file" });
const password = page.getByLabel("Archive password");
const back = () => click("Back to archive");

async function screenshot(name: string) {
  if (process.env.ARCHIVE_SHOTS)
    await page.screenshot({
      path: join(process.env.ARCHIVE_SHOTS, name + ".png"),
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
  const zip = await zipFixture();
  writeFileSync(join(cwd, "notes.zip"), zip);
  const a = await compress(new Blob(["first "]));
  const b = await compress(new Blob(["second"]));
  writeFileSync(
    join(cwd, "combined.txt.gz"),
    Buffer.from(await new Blob([a, b]).arrayBuffer()),
  );
  writeFileSync(join(cwd, "broken.zip"), zip.subarray(0, 40));
  writeFileSync(
    join(cwd, "guide.tar.gz"),
    Buffer.from(await (await compress(await tarFixture())).arrayBuffer()),
  );
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open notes.zip");
  await button("Browse docs").waitFor();
  await screenshot("directory");
  const whole = page.waitForEvent("download");
  await click("Download archive");
  assert.deepEqual(readFileSync(await (await whole).path()), zip);
  await button("Browse docs").press("ArrowRight");
  await page.waitForFunction(
    () =>
      document.activeElement?.getAttribute("data-member") === "docs/badge.svg",
  );
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await panel.getByText("Meet me", { exact: false }).waitFor();
  await click("Copy source");
  await button("Copied").waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), note);
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("searchbox", { name: "Find in file" });
  assert.ok(await find.evaluate((e) => document.activeElement === e));
  await find.fill("field guide");
  await page.getByText("1 of 2", { exact: true }).waitFor();
  await find.press("Enter");
  await page.getByText("2 of 2", { exact: true }).waitFor();
  await click("Wrap lines");
  const one = page.waitForEvent("download");
  await click("Save copy");
  const copy = await one;
  assert.equal(copy.suggestedFilename(), "guide.txt");
  assert.equal(readFileSync(await copy.path(), "utf8"), note);
  await panel.press("ArrowLeft");
  await page.waitForFunction(
    () =>
      document.activeElement?.getAttribute("data-member") === "docs/guide.txt",
  );
  await click("Preview docs/badge.svg");
  const image = panel.getByRole("img", { name: "docs/badge.svg" });
  await image.waitFor();
  assert.equal(
    await image.evaluate(
      (el) => el instanceof HTMLImageElement && el.naturalWidth,
    ),
    160,
  );
  await back();
  await click("Preview docs/data.bin");
  await page.getByText(/Preview supports UTF-8/).waitFor();
  await back();
  await click("Parent folder");
  await click("Browse empty");
  await page.getByText("Empty folder").waitFor();
  await click("Parent folder");
  await page.keyboard.press("ControlOrMeta+f");
  assert.ok(await search.evaluate((e) => document.activeElement === e));
  await search.fill("MAIN.");
  await click("Preview src/main.ts");
  await panel.getByText("const", { exact: true }).waitFor();
  await back();
  assert.equal(await search.inputValue(), "MAIN.");
  await search.fill("");
  await click("Preview private.txt");
  await password.fill("wrong");
  await click("Unlock");
  await page.getByText("Incorrect password. Try again.").waitFor();
  assert.equal(await password.inputValue(), "");
  await password.fill(secret);
  await password.press("Enter");
  await panel.getByText("Notes on pear trees").waitFor();
  await click("Open broken.zip");
  await page.getByText(/Could not open this archive/).waitFor();
  writeFileSync(join(cwd, "broken.zip"), zip);
  await click("Try again");
  await button("Browse docs").waitFor();
  await click("Open combined.txt.gz");
  await click("Preview combined.txt");
  await panel.getByText("first second").waitFor();
  await click("Open guide.tar.gz");
  await button("Browse notes").waitFor();
  assert.equal(await button("Preview shortcut").count(), 0);
  await click("Preview backup");
  await panel.getByText("Meet me", { exact: false }).waitFor();
  await back();
  await click("Browse notes");
  await click("Next entries");
  await click("Preview notes/105.txt");
  await panel.getByText("Meet me", { exact: false }).waitFor();
  await back();
  await click("Previous entries");
  await button("Preview notes/1.txt").waitFor();
  await page.keyboard.press("Control+Shift+n");
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "local.zip",
    mimeType: "application/zip",
    buffer: zip,
  });
  await click("Preview local.zip");
  await button("Preview legacy.txt").waitFor();
  await page.setViewportSize({ width: 410, height: 790 });
  await screenshot("phone");
  assert.ok(
    await page
      .locator(".archive-view")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await click("Preview legacy.txt");
  await password.fill(secret);
  await click("Unlock");
  await panel.getByText("Older notes").waitFor();
  await page.keyboard.press("Escape");
  await click("Preview local.zip");
  await click("Preview legacy.txt");
  await password.waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".archive-view").waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() =>
      JSON.stringify(localStorage).includes("orchard-311"),
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Archive folders, search, entry previews, downloads, encrypted ZIPs, TAR, gzip, pagination, recovery and responsive uploads passed.",
  );
} catch (e) {
  await captureFailure(browser);
  await screenshot("error");
  console.error((await page.locator("body").innerText()).slice(-900), errors);
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
