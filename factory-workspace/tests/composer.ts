import { customModel, chooseEffort, selection } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import {
  richComposer,
  readPrompt,
  toggleRichComposer,
} from "./rich-composer.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  readFileSync,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-composer-"));
const repo = join(home, "plain");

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

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
set -eu
file="$FACTORY_CODE_HOME/turns"
touch "$file"
turn=$(wc -l < "$file" | tr -d ' ')
echo "$turn" >> "$file"
cat > "$FACTORY_CODE_HOME/message-$turn"
echo "$@" > "$FACTORY_CODE_HOME/args-$turn"
if [ "$turn" = "0" ]; then
  while [ ! -e "$FACTORY_CODE_HOME/release" ]; do sleep 0.05; done
fi
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Reply number '"$turn"'"}}' '{"type":"turn.completed"}'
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
const page = await browser.newPage({ viewport: { width: 1360, height: 875 } });

await traceJourney(page);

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
    page.getByText(name, { exact: true }).first().waitFor();

  const message = field("Message");

  const value = async (text: string) => {
    await page.waitForFunction((text) => {
      const element = document.querySelector(".message-input");

      return (
        element instanceof HTMLElement &&
        Array.from(element.children, (child) => child.textContent).join(
          "\n",
        ) === text
      );
    }, text);
  };

  await page.goto(url);
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  await richComposer(page);
  await message.fill("Review the cha");
  await page.locator(".inline-suggestion").waitFor();
  await message.press("Tab");
  await value("Review the changes and flag potential regressions.");
  await message.fill("- [ ] task");
  await page.locator(".message-input [data-task-marker]").click();
  await value("- [x] task");
  await message.fill("");
  await click("Prompt tools");
  await page.getByText("Insert code", { exact: true }).click();
  await field("Code to insert").fill("const x = 1;");
  await click("Insert code block");
  await page.locator(".message-input .hljs-keyword").first().waitFor();
  await message.fill("Refine this idea");
  await message.press("Control+s");
  await value("");
  await message.press("Control+s");
  await value("Refine this idea");
  await message.fill("Another idea");
  await click("Prompt stash");
  await click("Stash current draft");
  await value("");
  await message.press("Control+s");
  const stashSearch = field("Search saved prompts");
  await stashSearch.and(page.locator(":focus")).waitFor();
  await stashSearch.press("ArrowUp");
  await page
    .getByRole("button", { name: /Refine this idea/ })
    .and(page.locator("[aria-current=true]"))
    .waitFor();
  await stashSearch.press("ArrowDown");
  await stashSearch.press("Enter");
  await value("Another idea");
  await message.fill("");
  await button("Prompt stash").getByText("2").waitFor();
  await click("Prompt stash");
  await stashSearch.fill("not a saved prompt");
  await stashSearch.press("Enter");
  await see("No matching prompts.");
  await stashSearch.fill("Refine");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await click("Copy saved prompt 1");
  await button("Copied").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "Refine this idea",
  );
  await value("");
  await page.getByRole("button", { name: /Refine this idea/ }).click();
  await value("Refine this idea");
  await message.fill("");
  const picker = page.getByLabel("Attach files", { exact: true });

  const sample = {
    name: "résumé.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("<script>bad()</script>\nClient notes"),
  };

  const image = {
    name: "snapshot.png",
    mimeType: "image/png",
    buffer: await page.screenshot(),
  };

  const intercepted = page.waitForEvent("request", (request) =>
    request.url().endsWith("/api/uploads"),
  );

  const resume = Promise.withResolvers<void>();
  await page.route(
    "**/api/uploads",
    async (route) => {
      await resume.promise;
      await route.abort();
    },
    { times: 1 },
  );
  await message.fill("Hold this");
  await picker.setInputFiles({ ...sample, name: "cancel.txt" });
  await intercepted;
  assert(await button("Send request").isDisabled());
  await click("Cancel upload cancel.txt");
  resume.resolve();
  await button("Cancel upload cancel.txt").waitFor({ state: "hidden" });
  assert(await button("Send request").isEnabled());
  await message.fill("");
  await picker.setInputFiles({
    ...image,
    name: "oversized.png",
    buffer: Buffer.concat([image.buffer, Buffer.alloc(10 * 1024 * 1024)]),
  });
  await click("Remove oversized.jpg");
  await click("Undo remove oversized.jpg");
  await click("Remove oversized.jpg");

  await picker.setInputFiles([sample, image]);
  await button("Remove snapshot.png").waitFor();
  await click("Preview résumé.txt");
  await page
    .getByRole("dialog")
    .getByText(/<script>bad/)
    .waitFor();

  const link = page
    .getByRole("dialog")
    .getByRole("link", { name: "Download résumé.txt" });

  const href = await link.getAttribute("href");
  assert(href);
  const partial = await fetch(url + href, { headers: { Range: "bytes=1-6" } });
  assert.equal(partial.status, 206);
  assert.match(partial.headers.get("content-disposition") ?? "", /^attachment/);
  assert.equal(await partial.text(), "script");
  const download = page.waitForEvent("download");
  await link.click();
  const saved = await download;
  assert.equal(saved.suggestedFilename(), sample.name);
  assert.deepEqual(readFileSync(await saved.path()), sample.buffer);
  await page.keyboard.press("Escape");
  await click("Preview snapshot.png");
  const preview = page.getByRole("img", { name: "snapshot.png" });
  await preview.waitFor();
  await preview.evaluate(async (img) => {
    if (img instanceof HTMLImageElement) await img.decode();
  });
  assert.equal(await button("Next image").count(), 0);
  const fitted = await preview.boundingBox();
  await preview.click();
  await button("Fit image").waitFor();
  const enlarged = await preview.boundingBox();
  assert(enlarged && fitted && enlarged.width > fitted.width);
  await page.keyboard.press("0");
  await button("Zoom in").waitFor();
  await page.keyboard.press("Escape");
  await button("Preview snapshot.png").and(page.locator(":focus")).waitFor();
  await picker.setInputFiles({ ...image, name: "details.png" });
  await click("Preview details.png");
  await see("2 of 2");
  await page.keyboard.press("ArrowRight");
  await preview.waitFor();
  await see("1 of 2");
  await click("Previous image");
  await page.getByRole("img", { name: "details.png" }).waitFor();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Download details.png" })
    .waitFor();
  await click("Zoom in");
  await click("Next image");
  await preview.waitFor();
  await button("Zoom in").waitFor();
  await page.keyboard.press("ArrowLeft");
  await see("2 of 2");
  await page.keyboard.press("Escape");
  await click("Remove details.png");
  await message.press("Control+s");
  await button("Remove snapshot.png").waitFor({ state: "hidden" });
  await click("Prompt stash");
  await page.getByRole("button", { name: /résumé.txt/ }).click();
  await button("Remove snapshot.png").waitFor();
  await page.reload();
  await button("Remove snapshot.png").waitFor();
  await message.evaluate((node) => {
    const data = new DataTransfer();
    data.setData("text/plain", "X".repeat(32768));
    node.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  const pasted = page.getByRole("button", { name: /Remove paste-.*\.txt/ });
  await pasted.click();
  await value("");
  await message.fill("First prompt");
  await click("Send request");
  await button("Queue follow-up").waitFor();
  await customModel(page, "queue-model");

  await chooseEffort(page, "high");

  const enqueue = async (text: string) => {
    await message.fill(text);
    await message.press("Enter");
    await value("");
    await see(text);
  };

  await button("Remove snapshot.png").waitFor({ state: "hidden" });
  await message.evaluate((node) => {
    const data = new DataTransfer();
    data.items.add(new File(["drop contents"], "dropped.md"));
    node.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: data,
      }),
    );
  });
  await button("Remove dropped.md").waitFor();
  await enqueue("Second task");
  await click("Collapse queued messages");
  await button("Edit queued message 1").waitFor({ state: "hidden" });
  await button("Pause queue").waitFor();
  await button("Expand queued messages").waitFor();
  await chooseEffort(page, "low");

  const thirdTask =
    "Third task\n" + "Keep this wrapped text intact. ".repeat(10).trim();

  await enqueue(thirdTask);
  await enqueue("Remove me");
  await click("Remove queued message 3");
  await page
    .getByText("Remove me", { exact: true })
    .waitFor({ state: "hidden" });
  await click("Move message 2 up");
  const queue = page.getByRole("region", { name: "Queued messages" });
  await queue
    .getByRole("button", { name: "Edit queued message 1" })
    .filter({ hasText: "Third task" })
    .waitFor();
  await message.press("Alt+ArrowUp");
  assert.equal(await field("Queued message").innerText(), "Second task");
  await click("Preview dropped.md");
  await see("drop contents");
  await page.keyboard.press("Escape");
  await click("Remove dropped.md");
  await page
    .getByRole("dialog")
    .getByLabel("Attach files")
    .setInputFiles({ ...sample, name: "edited.txt" });
  await button("Remove edited.txt").waitFor();
  const queuedField = field("Queued message");
  await queuedField.fill("- **Check** this");
  await queuedField.press("Enter");
  assert.equal(await readPrompt(queuedField), "- **Check** this\n- ");
  await queuedField.fill("Final task");
  await click("Save message");
  await see("Final task");
  await click("Pause queue");
  await button("Resume queue").waitFor();

  if (process.env.COMPOSER_SCREENSHOT)
    await page.screenshot({ path: process.env.COMPOSER_SCREENSHOT });
  await page.reload();
  await button("Resume queue").waitFor();
  await see("Final task");
  await see(thirdTask);
  await queue
    .getByText("Codex · queue-model · High", { exact: true })
    .waitFor();
  // Editing across windows should never overwrite a newer queue or the current draft.
  await message.fill("Keep my draft");
  await click("Edit queued message 2");
  await see("The queue is paused. Saving keeps it paused.");
  await queuedField.fill("My unsaved changes");
  const queueWindow = await browser.newPage();
  await queueWindow.goto(url);

  const move = (name: string) =>
    queueWindow.getByRole("button", { name, exact: true }).click();

  await move("Move message 2 up");
  await button("Add edits to draft").waitFor();
  await move("Move message 1 down");
  await queueWindow
    .getByRole("button", { name: "Edit queued message 1" })
    .filter({ hasText: "Third task" })
    .waitFor();
  await queueWindow.close();
  await click("Add edits to draft");
  await value("Keep my draft\n\nMy unsaved changes");
  await button("Remove edited.txt").waitFor();
  await click("Remove edited.txt");
  await message.fill("");
  await see("Final task");
  await button("Resume queue").waitFor();
  writeFileSync(join(home, "release"), "ok");
  await see("Reply number 0");
  assert.equal(await button("Jump to prompt").count(), 0);
  assert.equal(readFileSync(join(home, "turns"), "utf8"), "0\n");
  await click("Resume queue");
  await see("Reply number 2");
  assert.equal((await selection(page)).model, "queue-model");
  await queue.waitFor({ state: "hidden" });
  assert.match(readFileSync(join(home, "message-1"), "utf8"), /Third task/);
  assert.doesNotMatch(
    readFileSync(join(home, "message-1"), "utf8"),
    /Final task|Remove me/,
  );
  assert.match(
    readFileSync(join(home, "message-2"), "utf8"),
    /Third task[\s\S]+Reply number 1[\s\S]+Final task/,
  );
  assert.match(
    readFileSync(join(home, "args-2"), "utf8"),
    /--model queue-model/,
  );
  assert.match(
    readFileSync(join(home, "args-1"), "utf8"),
    /model_reasoning_effort="low"/,
  );
  assert.match(
    readFileSync(join(home, "args-2"), "utf8"),
    /model_reasoning_effort="high"/,
  );
  assert.equal((await selection(page)).effort.toLowerCase(), "high");
  const firstInput = readFileSync(join(home, "message-0"), "utf8");
  assert.match(firstInput, /résumé\.txt/);
  const args = readFileSync(join(home, "args-0"), "utf8");
  const path = /--image=([^\s]+)/.exec(args)?.[1];
  assert(path && firstInput.includes(path));
  assert.deepEqual(readFileSync(path), image.buffer);
  const finalInput = readFileSync(join(home, "message-2"), "utf8");
  assert.match(finalInput, /edited\.txt/);
  assert.doesNotMatch(finalInput, /dropped\.md|résumé\.txt/);
  const filePath = /"path":"([^"]+\/file\.txt)"/.exec(finalInput)?.[1];
  assert(filePath);
  assert.deepEqual(readFileSync(filePath), sample.buffer);
  await click("Preview edited.txt");
  await page.keyboard.press("Escape");
  await message.press("ArrowUp");
  await value("Final task");
  await button("Remove edited.txt").waitFor();
  await message.press("ArrowUp");
  await value(thirdTask);

  for (const plain of [false, true]) {
    if (plain) await toggleRichComposer(page);
    await message.press("ControlOrMeta+a");
    await message.press("ArrowRight");
    await message.press("ArrowUp");
    assert.equal(await readPrompt(message), thirdTask);
    await message.press("ArrowDown");
    assert.equal(await readPrompt(message), thirdTask);
    await message.press("ControlOrMeta+a");
    await message.press("ArrowLeft");
    await message.press("ArrowDown");
    assert.equal(await readPrompt(message), thirdTask);
    await message.press("ControlOrMeta+a");
    await message.press("ArrowUp");
    assert.equal(await readPrompt(message), thirdTask);
    await message.press("ControlOrMeta+a");
    await message.press("ArrowRight");
    await message.press("ArrowDown");
    assert.equal(await readPrompt(message), "Final task");
    await message.press("ArrowUp");
    assert.equal(await readPrompt(message), thirdTask);

    if (plain) await toggleRichComposer(page);
  }

  await message.press("ControlOrMeta+a");
  await message.press("ArrowRight");
  await message.press("ArrowDown");
  await value("Final task");
  await message.press("ArrowDown");
  await value("");
  await message.press("ArrowUp");
  await click("Remove edited.txt");
  await message.fill("My own edit");
  await message.press("ArrowUp");
  assert.equal(await message.innerText(), "My own edit");
  await click("Prompt stash");
  await click("Delete saved prompt 1");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /résumé.txt/ })
    .waitFor({ state: "hidden" });
  await click("Delete saved prompt 1");
  await page
    .getByRole("button", { name: /Another idea/ })
    .waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /Refine this idea/ }).click();
  await value("My own edit\n\nRefine this idea");
  await message.fill("original draft");
  await message.press("ControlOrMeta+a");
  await page.keyboard.type("_");
  await value("_original draft_");
  await page.keyboard.press("Control+Shift+n");
  await see("This repository opens in direct agent mode.");
  await message.fill("a different draft");
  await page.keyboard.press("Control+1");
  await value("_original draft_");
  await message.press("ControlOrMeta+z");
  await value("original draft");
  await page.keyboard.press("Control+Shift+n");
  await value("a different draft");
  await message.fill("");
  await page.keyboard.press("Control+1");
  await value("original draft");

  const long =
    "    **Preserve** the start. " + "x".repeat(42000) + " And the end.  ";

  await message.fill(long);
  await click("Send request");
  await see("Reply number 3");
  assert(readFileSync(join(home, "message-3"), "utf8").includes(long));

  await page.setViewportSize({ width: 390, height: 810 });
  await click("Jump to prompt");

  const prompts = page.getByRole("navigation", {
    name: "Prompts in this thread",
  });

  const first = prompts.getByRole("button", {
    name: /First prompt.*Reply number 0/,
  });

  await first.and(page.locator(":focus")).waitFor();
  await first.press("ArrowUp");
  await prompts
    .getByRole("button", { name: /Preserve.*Reply number 3/ })
    .and(page.locator(":focus"))
    .waitFor();
  assert.ok(
    await prompts.evaluate((menu) => menu.scrollWidth === menu.clientWidth),
  );
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await prompts.waitFor({ state: "hidden" });
  await page
    .locator(".request:focus")
    .filter({ hasText: "First prompt" })
    .waitFor();
  await click("Scroll to end");
  await page.setViewportSize({ width: 1360, height: 875 });

  const palette = async (command: string) => {
    await page.keyboard.press("Control+k");
    await field("Search commands and threads").fill(command);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: command, exact: true })
      .click();
  };

  await page
    .getByText("Reply number 3", { exact: true })
    .dblclick({ position: { x: 12, y: 9 } });
  await click("Cite selection");
  await field("Citation comment").fill("Expand this part");
  await click("Add to message");
  assert.match(
    await message.innerText(),
    /> \[Reply 4\][^\n]+\n> Reply\nExpand this part/,
  );
  await page.getByRole("link", { name: "Reply 4" }).click();
  assert.match(page.url(), /#reply-/);
  await message.fill("Please fix this & add tests");
  await palette("Copy thread link with draft");
  const threadLink = await field("Shareable link").inputValue();
  assert.match(
    threadLink,
    /#threads\/.*prompt=Please\+fix\+this\+%26\+add\+tests/,
  );
  await page.keyboard.press("Escape");
  await message.fill("Existing text");
  await page.goto(threadLink);
  await click("Append to draft");
  await value("Existing text\n\nPlease fix this & add tests");
  await palette("Copy prompt link");
  const newLink = await field("Shareable link").inputValue();
  assert.match(newLink, /#new\?prompt=/);
  await page.keyboard.press("Escape");
  await message.fill("");
  await page.goto(
    url +
      "/#new?prompt=mark%20this%E2%80%8B%20draft&provider=codex&model=link-model&effort=medium",
  );
  await page.getByText(/Invisible characters were removed/).waitFor();
  await page.getByRole("dialog").getByText("Medium", { exact: true }).waitFor();
  await click("Open draft");
  await value("mark this draft");
  assert.equal((await selection(page)).model, "link-model");
  assert.equal((await selection(page)).effort.toLowerCase(), "medium");
  await palette("Open prompt link");
  await field("Prompt link").fill(
    "https://app.t3.codes/new?prompt=Imported&pr=owner/repo/23",
  );
  await click("Review link");
  await page
    .getByRole("combobox", { name: "Draft project" })
    .selectOption({ label: "plain" });
  await click("Append to draft");
  await value("mark this draft\n\nImported\n\n#23");
  assert.equal(
    await message.getByRole("button", { name: "#23" }).getAttribute("title"),
    "https://github.com/owner/repo/pull/23",
  );
  const other = await browser.newPage();
  other.setDefaultTimeout(5000);
  await other.goto(newLink);
  await other.getByRole("button", { name: "Open draft", exact: true }).click();
  assert.equal(
    await readPrompt(other.getByRole("textbox", { name: "Message" })),
    "Existing text\n\nPlease fix this & add tests",
  );
  assert.equal((await selection(other)).model, "queue-model");
  await other.close();

  const destination = page
    .getByRole("complementary")
    .locator("[data-sidebar-id][data-upload-owner]")
    .first();

  await destination.evaluate((node) => {
    const data = new DataTransfer();
    data.items.add(
      new File(["sidebar upload"], "on-thread.txt", { type: "text/plain" }),
    );
    node.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: data,
      }),
    );
  });
  await button("Remove on-thread.txt").waitFor();
  assert.equal(await destination.getAttribute("aria-current"), "true");
  await click("Preview on-thread.txt");
  await see("sidebar upload");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Shift+n");
  await value("mark this draft\n\nImported\n\n#23");
  assert.equal(await button("Remove on-thread.txt").count(), 0);
  await destination.click();
  await button("Remove on-thread.txt").waitFor();
  assert.equal(readFileSync(join(home, "turns"), "utf8"), "0\n1\n2\n3\n");
  assert.deepEqual(errors, []);
  console.log(
    "Live Markdown, per-thread undo, uploads, previews, downloads, follow-up ordering, provider input, queue recovery, prompt recall, citations, stash and prompt links passed",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  throw e;
} finally {
  writeFileSync(join(home, "release"), "done");
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
