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

const home = mkdtempSync(join(tmpdir(), "factory-code-rewind-"));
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
set -eu
cat > "$FACTORY_CODE_HOME/input"
pwd > "$FACTORY_CODE_HOME/where"
echo "modified by agent" > note.txt
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Worktree updated."}}'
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
    page.getByRole("main").getByText(name, { exact: true }).first().waitFor();

  const message = field("Message");

  await page.goto(url);
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  await see("This repository opens in direct agent mode.");

  async function send() {
    await click("Send request");
  }

  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("previous attachment"),
  });
  await button("Remove notes.md").waitFor();
  await message.fill("Original request");
  await send();
  await see("Worktree updated.");

  const note = join(
    readFileSync(join(home, "where"), "utf8").trim(),
    "note.txt",
  );

  await click("Toggle terminal");
  const shell = page.getByRole("region", { name: "Terminal 1", exact: true });
  await shell.locator(".shell-screen[data-connected=true]").waitFor();
  await click("Edit from here");
  await page
    .getByRole("dialog")
    .getByText("Close running terminals and project actions first.")
    .waitFor();
  assert.equal(await button("Revert files too").count(), 0);
  await click("Cancel");
  await click("Kill terminal");
  await shell.getByRole("button", { name: "Reconnect" }).waitFor();
  await click("Toggle terminal");
  await message.fill("Unfinished draft");
  await click("Edit from here");
  assert(await button("Revert and keep changes").isDisabled());
  await click("Stash current draft");
  await click("Revert and keep changes");
  await button("Remove notes.md").waitFor();
  assert.equal(await message.innerText(), "Original request");
  assert.equal(readFileSync(note, "utf8"), "modified by agent\n");
  assert.equal(await button("Edit from here").count(), 0);
  await click("Remove notes.md");
  await message.fill("");
  await click("Recover prompt");
  assert.equal(await message.innerText(), "Original request");

  await message.fill("Replacement prompt");
  await send();
  await see("Worktree updated.");
  const input = readFileSync(join(home, "input"), "utf8");
  assert.match(input, /Replacement prompt/);
  assert.doesNotMatch(input, /Original request|Worktree updated/);
  await page.setViewportSize({ width: 390, height: 790 });
  writeFileSync(note, "manual edit");
  await click("Edit from here");
  await page
    .getByRole("dialog")
    .getByText("note.txt", { exact: true })
    .waitFor();

  const bounds = await page.getByRole("dialog").evaluate((node) => ({
    visible: node.clientWidth,
    total: node.scrollWidth,
    window: document.documentElement.scrollWidth,
  }));

  assert.equal(bounds.window, 390);
  assert.equal(bounds.visible, bounds.total);
  await click("Revert files too");
  await button("Remove notes.md").waitFor();
  assert.equal(await message.innerText(), "Replacement prompt");
  assert.equal(readFileSync(note, "utf8"), "modified by agent\n");
  await message.fill("Before the divider");
  await send();
  await see("Worktree updated.");
  await message.fill("/clear");
  await click("Start new session");
  await see("New session");
  await see("Before the divider");
  await button("Review turn 1").waitFor();
  await page.reload();
  await see("New session");
  await message.fill("Fresh context");
  await send();
  await button("Review turn 2").waitFor();
  const fresh = readFileSync(join(home, "input"), "utf8");
  assert.match(fresh, /Fresh context/);
  assert.doesNotMatch(fresh, /Before the divider|Worktree updated|\/clear/);
  await see("Before the divider");
  assert.deepEqual(errors, []);
  console.log(
    "Review, stash, recover prompt, attachment, both rewind modes and fresh sessions passed.",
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
