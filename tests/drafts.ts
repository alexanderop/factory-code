import { customModel, selection } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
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

const home = mkdtempSync(join(tmpdir(), "factory-code-drafts-"));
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
pwd -P >> "$FACTORY_CODE_HOME/paths"
touch "$file"
turn=$(wc -l < "$file" | tr -d ' ')
echo "$turn" >> "$file"
if [ "$turn" = "0" ]; then echo "Original" > note.txt; fi
cat > "$FACTORY_CODE_HOME/message-$turn"
echo "$@" > "$FACTORY_CODE_HOME/args-$turn"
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

const context = await browser.newContext({
  viewport: { width: 1360, height: 875 },
});

const page = await context.newPage();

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

  const value = async (text: string) => {
    await page.waitForFunction((expected) => {
      const input = document.querySelector(".message-input");

      return (
        input instanceof HTMLElement && input.innerText.trim() === expected
      );
    }, text);
  };

  const draft = (name: string) => button("Unsent draft · plain · " + name);
  const discard = (name: string) => click("Discard draft · " + name);
  const alpha = "Plan release";
  const beta = "Check docs";

  await customModel(page, "alpha");
  await message.fill(alpha);
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "outline.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("one"),
  });
  await button("Remove outline.txt").waitFor();
  assert.equal(await draft(alpha).count(), 0);
  await page.keyboard.press("Control+n");
  await field("Search projects").press("Enter");
  await value("");
  await draft(alpha).waitFor();
  assert.equal(await button("Remove outline.txt").count(), 0);
  await customModel(page, "beta");
  await message.fill(beta);
  await page.keyboard.press("Control+1");
  await value(alpha);
  assert.equal((await selection(page)).model, "alpha");
  await button("Remove outline.txt").waitFor();
  await page.keyboard.press("Control+1");
  await value(beta);
  await page.reload();
  await value(beta);
  assert.equal((await selection(page)).model, "beta");
  const search = page.getByRole("combobox", { name: "Search threads" });
  await search.fill('plain "outline.txt"');
  await page
    .getByRole("option", {
      selected: true,
      name: /Plan release.*File.*outline.txt.*Draft.*plain/,
    })
    .waitFor();
  await search.press("Enter");
  await value(alpha);
  await button("Remove outline.txt").waitFor();
  assert.equal(await search.inputValue(), "");
  await search.fill("plain");
  await page.getByRole("option", { name: /Check docs.*Draft.*plain/ }).click();
  await value(beta);
  assert.equal((await selection(page)).model, "beta");

  const intercepted = page.waitForEvent("request", (r) =>
    r.url().endsWith("/api/uploads"),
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
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "pending.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("pending"),
  });
  await intercepted;
  await button("Cancel upload pending.txt").waitFor();
  await click("New blank draft");
  await value("");
  await discard(alpha);
  await draft(beta).click({ button: "right" });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Discard draft", exact: true })
    .click();
  resume.resolve();
  await see("2 drafts discarded");
  await click("Undo");
  await draft(beta).click();
  await value(beta);
  assert.equal(await button("Cancel upload pending.txt").count(), 0);
  assert.equal(await button("Remove pending.txt").count(), 0);
  assert(await button("Send request").isEnabled());
  await click("Discard draft");
  await value("");
  await message.fill("Keep newer text");
  await click("Undo");
  await see("Kept newer edits. A draft could not be restored.");
  await value("Keep newer text");
  await draft(alpha).click();
  await button("Remove outline.txt").waitFor();
  await click("Discard draft");
  await value("");
  await button("New thread").first().focus();
  await page.keyboard.press("Control+z");
  await value(alpha);
  await button("Remove outline.txt").waitFor();

  const other = await context.newPage();
  other.setDefaultTimeout(7500);
  other.on("pageerror", (error) => errors.push(error.message));
  await other.goto(url);

  const second = other.getByRole("button", {
    name: "Unsent draft · plain · Keep newer text",
  });

  await second.click();

  const otherMessage = other.getByRole("textbox", {
    name: "Message",
    exact: true,
  });

  await otherMessage.fill("Other tab");
  await draft("Other tab").waitFor();
  await value(alpha);
  await other
    .getByRole("button", { name: "Unsent draft · plain · " + alpha })
    .click();
  await customModel(other, "shared-model");
  await otherMessage.getByText(alpha, { exact: true }).waitFor();
  await otherMessage.press("ControlOrMeta+a");
  await other.keyboard.insertText("Updated release");
  await value("Updated release");
  assert.equal((await selection(page)).model, "shared-model");
  await message.fill(alpha);
  await otherMessage.getByText(alpha, { exact: true }).waitFor();
  await other.close();
  const longDraft = alpha + " details".repeat(16) + " launch checklist";
  await message.fill(longDraft);
  await page.setViewportSize({ width: 390, height: 810 });
  await click("Show sidebar");
  await draft("Other tab").click();
  await value("Other tab");
  await click("Show sidebar");
  await search.fill('plain "launch checklist"');
  await page
    .getByRole("option", { name: /Plan release.*launch checklist/ })
    .click();
  await button("Show sidebar").waitFor();
  await value(longDraft);
  await page.waitForFunction(() =>
    document.activeElement?.matches(".message-input"),
  );
  await message.fill(alpha);
  await value(alpha);
  const sendPosition = await button("Send request").boundingBox();
  assert(sendPosition && sendPosition.x > 300);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.setViewportSize({ width: 1360, height: 875 });
  await page.reload();
  await value(alpha);
  await draft("Other tab").waitFor();
  await send();
  await see("Reply number 0");
  assert.match(readFileSync(join(home, "message-0"), "utf8"), /outline\.txt/);
  assert.equal(await draft(alpha).count(), 0);
  await message.fill("A follow-up");
  await customModel(page, "follow-up");
  await click("Discard draft");
  await value("");
  await click("Undo");
  await value("A follow-up");
  assert.equal((await selection(page)).model, "follow-up");
  await discard("Other tab");
  await button("Undo").waitFor();
  await button("Undo").waitFor({ state: "hidden" });
  await page.reload();
  await value("A follow-up");
  assert.equal(await page.getByRole("region", { name: "Drafts" }).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Independent draft sessions, storage, navigation, attachments and guarded undo passed.",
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
