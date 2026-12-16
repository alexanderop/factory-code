import { mediaFixtures, richReplies, richText } from "./richReplies.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { viewers } from "./viewer.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-markdown-"));
const repo = join(home, "plain");

mkdirSync(repo);

git(repo, "init", "-b", "main");

mediaFixtures(repo);

git(repo, "add", ".");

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

const text = [
  "## Ship **today**",
  "",
  "Cost $5 and $10. Formula $x^2$ or \\(n+1\\). [Guide](docs/README.md) [External](https://example.org/help)[^a]",
  "",
  "[Report page](page.html) [Report lines](page.html#L2-L3)",
  "",
  "- [x] Tested",
  "- [ ] Review",
  "",
  "| Name | Score |",
  "| ---- | ----: |",
  "| *Alex*, Jr | 12 |",
  "",
  "~~~ts",
  "const a = 1 < 2",
  "~~~",
  "",
  "~~~text",
  "unbroken".repeat(90),
  "~~~",
  "",
  "~~~factory-theme",
  '{"name":"Agent sky","canvas":"#101828","accent":"#356aea"}',
  "~~~",
  "",
  "~~~math",
  "\\frac{1}{2}",
  "~~~",
  "",
  "$$",
  "a + b = c",
  "$$",
  "",
  "<script>alert(1)</script> ![pixel](https://example.org/tracker) [Escape](../outside.txt)",
  "",
  ...richText,
  "",
  "[^a]: Remember the changelog.",
].join("\n");

writeFileSync(
  join(home, "reply"),
  JSON.stringify({
    type: "item.completed",
    item: { type: "agent_message", text },
  }) + "\n",
);

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
cat >/dev/null
mkdir -p docs
printf '<!doctype html>\n<h2>Dashboard</h2>\n<p>Line three</p>\n' > page.html
printf 'Name\tCount\nLucia\t23\n' > names.tsv
printf '# Documentation\n\n[Open note](../note.txt)\n' > docs/README.md
echo 'Notes from project' > note.txt
cat "$FACTORY_CODE_HOME/reply"
echo '{"type":"turn.completed"}'
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_PORT: "0",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();

const context = await browser.newContext({
  viewport: { width: 1360, height: 875 },
});

const page = await context.newPage();

// Playwright DOM snapshots inject scripts into the deliberately sandboxed preview.
await traceJourney(page, false);

page.setDefaultTimeout(7500);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const field = (name: string) =>
    page.getByRole("textbox", { name, exact: true });

  const click = (name: string) => button(name).click();

  const see = (name: string) =>
    page.getByRole("main").getByText(name, { exact: true }).first().waitFor();

  const message = field("Message");

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  page.on("request", (r) => {
    if (r.url().includes("example.org")) errors.push(r.url());
  });
  page.on("console", (c) => {
    if (c.type() === "error") errors.push(c.text().slice(0, 200));
  });
  let remoteLoads = 0;
  await page.route("https://media.invalid/**", (route) => {
    remoteLoads++;

    return route.fulfill({
      contentType: "image/gif",
      body: Buffer.from(
        "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
        "base64",
      ),
    });
  });
  await page.goto(url);
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  async function send() {
    await click("Send request");
  }

  await message.fill("Explain **this**");
  await send();
  const heading = page.getByRole("heading", { name: "Ship today" });
  await heading.waitFor();
  await see("Explain **this**");
  const feed = page.locator(".feed");
  const end = button("Scroll to end");

  // Diagrams can resize the transcript between the click and the next
  // ResizeObserver callback. Check the actual scroll position after it settles.
  const atEnd = () =>
    page.waitForFunction(() => {
      const node = document.querySelector(".feed");

      return (
        node &&
        node.scrollTop > 0 &&
        node.scrollHeight - node.clientHeight - node.scrollTop < 2
      );
    });

  await atEnd();
  assert.equal(await end.count(), 0);
  await feed.evaluate((node) => {
    node.scrollTop = 90;
  });
  await end.waitFor();
  await page.keyboard.press("Control+Alt+n");
  await heading.waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: /Explain .*this/ })
    .first()
    .click();
  await heading.waitFor();
  await end.waitFor();
  assert.ok(Math.abs((await feed.evaluate((node) => node.scrollTop)) - 90) < 2);
  await click("Scroll to end");
  await end.waitFor({ state: "hidden" });
  await atEnd();
  await click("Copy message");
  await button("Copied").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "Explain **this**",
  );
  await click("Preview theme");
  assert.equal(await page.getByLabel("Theme name").inputValue(), "Agent sky");
  await page
    .locator('html[data-theme="preview"]')
    .waitFor({ state: "attached" });
  await click("Cancel");
  await page.keyboard.press("Escape");
  await page
    .locator('html[data-theme="graphite"]')
    .waitFor({ state: "attached" });
  assert.equal(await page.locator(".katex").count(), 0);
  assert.equal(
    await page.getByRole("checkbox", { name: "Task" }).first().isChecked(),
    true,
  );
  const task = page.getByRole("checkbox", { name: "Task" }).first();
  await task.click();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>(".md-task input")?.checked ===
        false &&
      !document.querySelector<HTMLInputElement>(".md-task input")?.disabled,
  );
  await page.reload();
  await heading.waitFor();
  assert.equal(await task.isChecked(), false);
  await page.getByRole("cell", { name: "12" }).waitFor();
  await page.getByText("const", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Footnote 1" }).click();
  assert.equal(
    await page.evaluate(() => document.activeElement?.tagName),
    "LI",
  );
  await page.getByRole("link", { name: "Back to reference 1" }).click();
  assert.equal(
    await page.getByRole("link", { name: "External" }).getAttribute("href"),
    "https://example.org/help",
  );
  assert.equal(await button("Escape").count(), 0);
  assert.equal(
    await page.locator(".markdown script,.markdown img[src^=http]").count(),
    0,
  );
  assert.equal(remoteLoads, 0);
  await richReplies(page);
  assert.equal(remoteLoads, 1);
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  const compact = page.getByRole("checkbox", { name: "Compact table rows" });
  const cell = page.getByRole("cell", { name: "12" });
  const height = await cell.evaluate((node) => node.clientHeight);
  await compact.check();
  assert.ok((await cell.evaluate((node) => node.clientHeight)) < height);
  await click("Copy table as Markdown");
  await button("Copied").waitFor();
  assert.equal(
    await clip(),
    "| Name | Score |\n| ---- | ----: |\n| *Alex*, Jr | 12 |",
  );
  assert(await compact.isChecked());
  await compact.uncheck();
  await click("Copy TSV");
  await button("Copied").waitFor();
  assert.equal(await clip(), "Name\tScore\nAlex, Jr\t12");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  assert.equal((await download).suggestedFilename(), "table.csv");
  const block = page.locator(".md-block").filter({ hasText: "unbroken" });
  const pre = block.locator("pre");
  const wrap = block.getByRole("checkbox", { name: "Wrap code lines" });

  const overflows = () =>
    pre.evaluate((node) => node.scrollWidth > node.clientWidth);

  assert(await overflows());
  await wrap.focus();
  await wrap.press("Space");
  assert.equal(await overflows(), false);
  assert.equal(
    await page
      .getByRole("checkbox", { name: "Wrap code lines" })
      .first()
      .isChecked(),
    false,
  );
  await block.getByRole("button", { name: "Copy code" }).click();
  await block.getByRole("button", { name: "Copied" }).waitFor();
  assert.equal(await clip(), "unbroken".repeat(90));
  assert(await wrap.isChecked());
  await wrap.uncheck();
  assert(await overflows());
  await button("Copy code").first().click();
  await page.waitForFunction(
    async () => (await navigator.clipboard.readText()) === "const a = 1 < 2",
  );
  await click("Settings");
  await click("Appearance");
  await page.getByRole("switch", { name: "Render math" }).click();
  await page.keyboard.press("Escape");
  await page.locator(".katex").nth(3).waitFor();
  assert.equal(await page.locator(".katex").count(), 4);
  await page
    .locator(".md-math")
    .first()
    .evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  await page.keyboard.press("ControlOrMeta+c");
  assert.equal(await clip(), "$x^2$");
  await click("Copy Markdown");
  await button("Copied").waitFor();
  assert.equal(await clip(), text);
  await click("Show source");
  assert.equal(await page.locator(".report-text").textContent(), text);
  await click("Show preview");
  await heading.waitFor();
  await page.keyboard.press("Control+Shift+f");
  await field("Find in thread").fill("**today**");
  await see("**today**");
  assert.equal(await end.count(), 0);
  await page.keyboard.press("Escape");
  await message.and(page.locator(":focus")).waitFor();
  await heading.waitFor();
  await page.reload();
  await page.locator(".katex").nth(3).waitFor();

  if (process.env.MD_SHOTS)
    await page
      .locator(".md-message")
      .screenshot({ path: join(process.env.MD_SHOTS, "reply.png") });
  await page.setViewportSize({ width: 390, height: 780 });
  await heading.waitFor();
  assert.ok(
    await page.locator(".feed").evaluate((e) => e.scrollWidth <= e.clientWidth),
  );

  if (process.env.MD_SHOTS)
    await page
      .locator(".md-message")
      .screenshot({ path: join(process.env.MD_SHOTS, "mobile.png") });
  await page.setViewportSize({ width: 1360, height: 875 });
  await click("Guide");
  const editor = field("Edit docs/README.md");
  await editor.click();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("## Unsaved heading");
  await see("Unsaved");
  await click("Preview Markdown");
  await page.getByRole("heading", { name: "Unsaved heading" }).waitFor();
  await click("Edit source");
  await editor.focus();
  await editor.press("ControlOrMeta+z");
  await button("Reload file").waitFor();
  assert.ok(!(await editor.innerText()).includes("Unsaved heading"));
  await click("Preview Markdown");
  await click("Open note");
  await field("Edit note.txt").waitFor();
  await click("Toggle thread details");
  await click("Browse files");
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "draft.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Attachment\n\n$y$"),
  });
  await click("Preview draft.md");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "Attachment" }).waitFor();
  await dialog.locator(".katex").waitFor();
  await dialog.getByRole("button", { name: "Show source" }).click();
  assert.equal(
    await dialog.locator("pre").textContent(),
    "# Attachment\n\n$y$",
  );
  await viewers(page);
  assert.deepEqual(errors, []);
  console.log(
    "Markdown replies, clipboard, tables, footnotes, search, math, local links, unsaved edits, undo and attachment preview passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-1500));
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
