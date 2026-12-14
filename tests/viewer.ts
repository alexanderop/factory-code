import { type Page } from "playwright";
import { join } from "node:path";
import assert from "node:assert/strict";

const html = [
  "<!doctype html><html><head>",
  '<meta http-equiv="refresh" content="0;url=https://example.org/refreshed">',
  '<link rel="stylesheet" href="https://example.org/stylesheet">',
  "<style>h2 { color:rgb(24, 97, 143) }</style></head>",
  '<body><h2 onclick="alert(1)">Budget</h2>',
  "<table><tr><td>12</td></tr></table>",
  '<a href="https://example.org/page">Visit</a>',
  '<script>document.body.innerText="Changed"</script>',
  '<img src="https://example.org/pixel">',
  '<iframe src="https://example.org/frame"></iframe>',
  '<img alt="dot" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==">',
  "</body></html>",
].join("\n");

export async function viewers(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = (name: string) => button(name).click();
  const dialog = page.getByRole("dialog");
  const find = page.getByRole("searchbox", { name: "Find in preview" });
  const clip = () => page.evaluate(() => navigator.clipboard.readText());

  async function attach(name: string, source: string) {
    await page.getByLabel("Attach files", { exact: true }).setInputFiles({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(source),
    });
    await click("Preview " + name);
    await dialog.getByRole("region", { name: "File preview" }).waitFor();
  }

  async function close() {
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  }

  await close();

  const rows = Array.from(
    { length: 105 },
    (_, i) => "Team " + i + "," + (105 - i),
  );

  const csv = ["Team,Score", '"Alex, Jr",0', ...rows].join("\r\n");
  await attach("score.csv", csv);
  await dialog.getByRole("cell", { name: "Alex, Jr" }).waitFor();
  await click("Next page");
  await dialog.getByText("101–106 of 106 rows").waitFor();
  await dialog.getByRole("cell", { name: "Team 104" }).waitFor();
  await click("Sort by Score");
  await dialog.getByText("1–100 of 106 rows").waitFor();
  assert.equal(
    await dialog.getByRole("row").nth(2).getByRole("cell").first().innerText(),
    "Team 104",
  );
  await page.keyboard.press("ControlOrMeta+f");
  const filter = dialog.getByRole("searchbox", { name: "Filter rows" });
  assert.ok(await filter.evaluate((e) => document.activeElement === e));
  await filter.fill("Team 0");
  await dialog.getByText("1–1 of 1 rows").waitFor();
  await click("Copy source");
  await button("Copied").waitFor();
  assert.equal(
    (await clip()).replaceAll("\r\n", "\n"),
    csv.replaceAll("\r\n", "\n"),
  );

  if (process.env.VIEWER_SHOTS)
    await dialog.screenshot({
      path: join(process.env.VIEWER_SHOTS, "filtered.png"),
    });
  await dialog.getByRole("button", { name: "Show source" }).click();
  assert.equal(await dialog.locator("pre").textContent(), csv);
  await dialog.getByRole("button", { name: "Show preview" }).click();
  await dialog.getByText("1–1 of 1 rows").waitFor();
  await close();
  await attach("index.html", html);
  const frame = page.frameLocator('iframe[title="HTML preview of index.html"]');
  const label = frame.getByRole("heading", { name: "Budget" });
  await label.waitFor();
  assert.equal(
    await label.evaluate((e) => getComputedStyle(e).color),
    "rgb(24, 97, 143)",
  );
  assert.equal(
    await frame
      .locator("script,[onclick],iframe,a[href],link,meta[http-equiv=refresh]")
      .count(),
    0,
  );
  await frame.getByRole("cell", { name: "12" }).waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector("iframe.viewer-html")?.getAttribute("sandbox") ===
      "",
  );
  await frame.getByAltText("dot").evaluate(async (e) => {
    if (e instanceof HTMLImageElement) await e.decode();
  });
  await page.keyboard.press("ControlOrMeta+f");
  await find.waitFor();
  await find.fill("example.org");
  await dialog.getByText("1 of 5", { exact: true }).waitFor();
  await close();
  const source = '{"key":9007199254740993,"another":"key"}';
  await attach("a.json", source);
  await dialog.getByText("9007199254740993", { exact: true }).waitFor();
  assert.ok((await dialog.locator("pre").textContent())?.includes("\n"));
  await dialog.getByRole("button", { name: "Show source" }).click();
  await dialog.getByText("9007199254740993", { exact: true }).waitFor();
  assert.equal(await dialog.locator("pre").textContent(), source);
  await find.fill("key");
  await dialog.getByText("1 of 2").waitFor();
  await find.press("Enter");
  await dialog.getByText("2 of 2").waitFor();
  await click("Next match");
  await dialog.getByText("1 of 2").waitFor();
  await close();
  await attach("find.md", "# One **two** three\n\nOne two again");
  await dialog.getByRole("heading", { name: "One two three" }).waitFor();
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.insertText("one two");
  await dialog.getByText("1 of 2").waitFor();
  await find.press("Shift+Enter");
  await dialog.getByText("2 of 2").waitFor();
  assert.equal(
    await page.evaluate(() => CSS.highlights.get("preview-current")?.size),
    1,
  );
  await close();
  assert.ok(
    !(await page.evaluate(() => CSS.highlights.has("preview-current"))),
  );
  await attach("a.ts", "const n: number = 17;\n");
  await dialog.getByText("const", { exact: true }).waitFor();
  await click("Wrap lines");
  assert.equal(await button("Wrap lines").getAttribute("aria-pressed"), "true");
  await close();
  await attach("bad.csv", 'X,Y\n1,"oops');
  await dialog.getByText(/Unclosed quoted field/).waitFor();
  assert.equal(await dialog.locator("pre").textContent(), 'X,Y\n1,"oops');
  await close();

  await click("Report page");
  const report = page.frameLocator('iframe[title="HTML preview of page.html"]');
  await report.getByRole("heading", { name: "Dashboard" }).waitFor();
  await click("Edit source");
  const editor = page.getByRole("textbox", { name: "Edit page.html" });
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("<b>Temporary</b>");
  await click("Preview HTML");
  await report.getByText("Temporary").waitFor();
  await click("Edit source");
  await editor.press("ControlOrMeta+z");
  await button("Reload file").waitFor();
  await click("Toggle thread details");
  await click("Browse files");
  await click("Report lines");
  await button("Comment on selection").waitFor();
  assert.equal(
    (await page.evaluate(() => window.getSelection()?.toString()))?.trim(),
    "<h2>Dashboard</h2>\n<p>Line three</p>",
  );
  await click("Show chat beside files");
  const chat = page.getByRole("region", { name: "Conversation beside files" });
  await chat.getByRole("heading", { name: "Ship today" }).waitFor();
  await click("Hide file list");
  await button("Open names.tsv").waitFor({ state: "hidden" });
  await click("Comment on selection");
  await dialog
    .getByRole("textbox", { name: "Review comment" })
    .fill("Check this heading");
  await click("Add to message");
  await chat.getByRole("button", { name: /Review page.html:2-3/ }).waitFor();
  await click("Mention in chat");
  const message = chat.getByRole("textbox", { name: "Message", exact: true });
  await message.waitFor();
  assert.ok((await message.innerText()).includes("page.html"));
  await message.fill("Keep this draft when I expand the editor.");
  assert.ok(await chat.evaluate((e) => e.scrollWidth <= e.clientWidth));

  if (process.env.VIEWER_SHOTS)
    await page.screenshot({
      path: join(process.env.VIEWER_SHOTS, "split.png"),
    });
  await click("Show file list");
  await click("Hide chat beside files");
  await chat.waitFor({ state: "hidden" });
  await click("Show chat beside files");
  await message.waitFor();
  assert.equal(
    await message.innerText(),
    "Keep this draft when I expand the editor.",
  );
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("Unsaved work");
  await button("Discard edits").waitFor();
  await chat.getByRole("button", { name: "Send request", exact: true }).click();
  await chat.getByRole("heading", { name: "Ship today" }).nth(1).waitFor();
  await page.locator(".file-editor [contenteditable=true]").waitFor();
  assert.ok((await editor.innerText()).includes("Unsaved work"));
  await editor.press("ControlOrMeta+z");
  await button("Reload file").waitFor();
  await page.keyboard.insertText("Discard draft");
  await click("Discard edits");
  await button("Reload file").waitFor();
  assert.ok(!(await editor.innerText()).includes("Discard draft"));
  await click("Hide chat beside files");
  await editor.press("ControlOrMeta+f");
  await page.locator(".cm-search input[name=search]").waitFor();
  await page.keyboard.press("Escape");
  await click("Open names.tsv");
  await click("Preview TSV");
  await page.getByRole("cell", { name: "Lucia" }).waitFor();
  await page.setViewportSize({ width: 390, height: 780 });
  await click("Hide file list");
  await page.getByRole("cell", { name: "Lucia" }).waitFor();

  if (process.env.VIEWER_SHOTS)
    await page.screenshot({
      path: join(process.env.VIEWER_SHOTS, "mobile.png"),
    });
  assert.ok(
    await page
      .locator(".file-view")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  );
  console.log(
    "CSV, TSV, JSON, HTML isolation, highlighting, preview search, copy, line ranges and CodeMirror find passed.",
  );
}
