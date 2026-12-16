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
import { manual } from "./pdfFixture.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-pdf-"));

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

  if (process.env.PDF_SHOTS) console.log(c.type(), c.text().slice(0, 180));
});

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();
const find = page.getByRole("searchbox", { name: "Find in PDF" });
const number = page.getByRole("spinbutton", { name: "Page number" });

const canvas = (n: number) =>
  page.locator('.pdf-page[data-rendered] canvas[aria-label="Page ' + n + '"]');

const screenshot = async (name: string) => {
  if (process.env.PDF_SHOTS)
    await page.screenshot({ path: join(process.env.PDF_SHOTS, name + ".png") });
};

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);
  await page.goto(url);
  await click("Approve & continue");
  await page.getByText("Run completed", { exact: true }).waitFor();
  const worktrees = join(home, "worktrees");
  const cwd = join(worktrees, readdirSync(worktrees)[0]);
  writeFileSync(join(cwd, "guide.pdf"), manual());
  writeFileSync(join(cwd, "broken.pdf"), "%PDF-invalid");
  await click("Toggle thread details");
  await click("Browse files");
  const request = page.waitForRequest((r) => r.url().endsWith("/api/document"));
  await click("Open guide.pdf");
  const payload = (await request).postDataJSON();

  const headers = {
    "X-Factory-Code": "1",
    Origin: url,
    "Content-Type": "application/json",
  };

  const route = url + "/api/document";
  assert.equal(
    (await fetch(route, { method: "POST", body: "{}" })).status,
    403,
  );

  for (const patch of [{ path: "../guide.pdf" }, { version: "outdated" }]) {
    assert.equal(
      (
        await fetch(route, {
          method: "POST",
          headers,
          body: JSON.stringify({ ...payload, ...patch }),
        })
      ).status,
      400,
    );
  }

  await canvas(1).waitFor();
  assert.ok(
    await canvas(1).evaluate(
      (element) =>
        element instanceof HTMLCanvasElement &&
        element.getContext("2d")!.getImageData(5, 5, 1, 1).data[0] < 100,
    ),
  );
  assert.ok((await page.locator(".pdf-page").count()) < 5);
  assert.equal(await button("Save file").count(), 0);
  const region = page.getByRole("region", { name: "guide.pdf" });

  const dimensions = await region.evaluate((el) => [
    el.clientWidth,
    el.scrollWidth,
  ]);

  assert.equal(dimensions[0], dimensions[1]);
  const initial = await canvas(1).boundingBox();
  assert.ok(initial && Math.abs(initial.width - dimensions[0] + 28) < 1);
  const x = initial.x + 100;
  const y = initial.y + 100;
  await region.evaluate(
    (el, { x, y }) => {
      for (const [type, scale] of [
        ["gesturestart", 1],
        ["gesturechange", 1.3],
      ] as const) {
        const event = Object.assign(
          new Event(type, { bubbles: true, cancelable: true }),
          { clientX: x, clientY: y, scale },
        );

        if (el.dispatchEvent(event)) throw Error("Gesture was not handled");
      }
    },
    { x, y },
  );
  await page
    .locator('button[aria-label="Fit width"][aria-pressed="false"]')
    .waitFor();
  await canvas(1).waitFor();
  const enlarged = await canvas(1).boundingBox();
  assert.ok(enlarged && enlarged.width > initial.width);
  assert.ok(Math.abs((x - enlarged.x) / 1.3 - 100) < 1);
  assert.ok(Math.abs((y - enlarged.y) / 1.3 - 100) < 1);
  await click("Fit width");
  await click("Next page");
  await canvas(2).waitFor();
  // The reader pre-renders adjacent canvases before it updates the toolbar.
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>(".pdf-tools input[type=number]")
        ?.value === "2",
  );
  await number.fill("6");
  // A zoom update redraws the toolbar while the page number is still a draft.
  await page.locator(".pdf-scroll").dispatchEvent("wheel", {
    ctrlKey: true,
    deltaY: -30,
    clientX: x,
    clientY: y,
  });
  await page
    .locator('button[aria-label="Fit width"][aria-pressed="false"]')
    .waitFor();
  assert.equal(await number.inputValue(), "6");
  await number.press("Enter");
  await canvas(6).waitFor();
  await click("Fit width");
  assert.equal(await canvas(1).count(), 0);
  await page.keyboard.press("ControlOrMeta+f");
  await find.waitFor();
  assert.ok(await find.evaluate((e) => document.activeElement === e));
  await find.fill("solarwind");
  await page.getByText("1 of 2", { exact: true }).waitFor();
  await page.locator(".pdf-selected").first().waitFor();
  assert.deepEqual(await page.locator(".pdf-selected").allTextContents(), [
    "Solar",
    "wind",
  ]);
  await screenshot("search");
  await find.press("Enter");
  await canvas(9).waitFor();
  await page.getByText("2 of 2", { exact: true }).waitFor();
  const mark = page.locator(".pdf-selected").first();
  const vertical = await mark.boundingBox();
  assert.ok(vertical && vertical.height > vertical.width);
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>(".pdf-tools input[type=number]")
        ?.value === "9",
  );
  await screenshot("rotated");
  assert.equal(
    await mark.evaluate((e) => getComputedStyle(e.parentElement!).userSelect),
    "text",
  );
  await click("Rotate clockwise");
  await page
    .locator('.pdf-text[data-main-rotation="180"] .pdf-selected')
    .first()
    .waitFor();
  await click("Zoom in");
  await canvas(9).waitFor();
  assert.equal(await button("Fit width").getAttribute("aria-pressed"), "false");
  await click("Fit width");
  await canvas(9).waitFor();
  await page.locator(".pdf-scroll").dispatchEvent("wheel", {
    ctrlKey: true,
    deltaY: -80,
    clientX: 850,
    clientY: 460,
  });
  await page
    .locator('button[aria-label="Fit width"][aria-pressed="false"]')
    .waitFor();
  await click("Fit width");
  await find.press("Shift+Enter");
  await canvas(2).waitFor();
  await find.press("Escape");
  await find.waitFor({ state: "hidden" });
  await page.waitForFunction(() =>
    document.activeElement?.classList.contains("pdf-scroll"),
  );
  const download = page.waitForEvent("download");
  await click("Download PDF");
  assert.deepEqual(readFileSync(await (await download).path()), manual());
  await click("Open broken.pdf");
  await page.getByText(/Unable to open this PDF/).waitFor();
  writeFileSync(join(cwd, "broken.pdf"), manual(1));
  await click("Try again");
  await canvas(1).waitFor();
  await click("Open guide.pdf");
  await canvas(2).waitFor();
  await page.keyboard.press("Control+Shift+n");
  await page
    .getByLabel("Attach files", { exact: true })
    .setInputFiles("tests/fixtures/locked-guide.pdf");
  await click("Preview locked-guide.pdf");
  const password = page.getByLabel("PDF password");
  page.on("request", (r) => {
    if (r.url().includes("meadow") || r.postData()?.includes("meadow"))
      errors.push("PDF password in request");
  });
  await password.fill("wrong");
  await click("Unlock");
  await page.getByText("Incorrect password. Try again.").waitFor();
  assert.equal(await password.inputValue(), "");
  await password.fill("meadow");
  await password.press("Enter");
  await canvas(1).waitFor();
  await page.setViewportSize({ width: 410, height: 790 });
  await click("Find in PDF");
  await find.fill("Solarwind");
  await page.locator(".pdf-selected").first().waitFor();
  await screenshot("mobile");
  assert.ok(
    await page
      .locator(".pdf-reader")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await click("Close PDF search");
  await page.keyboard.press("Escape");
  await click("Preview locked-guide.pdf");
  await password.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await page.evaluate(() => JSON.stringify(localStorage).includes("meadow")),
    false,
  );
  await page.waitForFunction(() => !document.querySelector(".pdf-reader"));
  // The host unmounts before Chromium delivers its worker-close events.
  await Promise.all(
    page
      .workers()
      .filter((w) => w.url().includes("pdf.worker"))
      .map((worker) => worker.waitForEvent("close", { timeout: 5000 })),
  );
  assert.equal(
    page.workers().filter((w) => w.url().includes("pdf.worker")).length,
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PDF workspace, navigation, search, rotation, zoom, download, recovery and encrypted uploads passed",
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

  rmSync(home, { force: true, recursive: true });
}
