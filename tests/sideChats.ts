import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  existsSync,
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

const home = mkdtempSync(join(tmpdir(), "factory-code-side-chats-"));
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
file="$FACTORY_CODE_HOME/turns"
pwd -P >> "$FACTORY_CODE_HOME/paths"
touch "$file"
turn=$(wc -l < "$file" | tr -d ' ')
echo "$turn" >> "$file"
if [ "$turn" = "0" ]; then echo "Original" > note.txt; fi
cat > "$FACTORY_CODE_HOME/message-$turn.tmp"
mv "$FACTORY_CODE_HOME/message-$turn.tmp" "$FACTORY_CODE_HOME/message-$turn"
echo "$@" > "$FACTORY_CODE_HOME/args-$turn"
if [ "$turn" = "1" ] || [ "$turn" = "2" ]; then
  n=0
  while [ ! -f "$FACTORY_CODE_HOME/release-$turn" ] && [ "$n" -lt 250 ]; do
    n=$((n+1))
    sleep 0.1
  done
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

  const read = (name: string) => readFileSync(join(home, name), "utf8").trim();
  const panel = page.getByRole("complementary", { name: "Side chat" });
  const side = field("Side message");
  await message.fill("Parent task");
  await send();
  await see("Reply number 0");
  await message.fill("Work in background");
  await send();
  await button("Queue follow-up").waitFor();

  for (let i = 0; i < 200 && !existsSync(join(home, "message-1")); i++)
    await page.waitForTimeout(20);
  assert.match(read("message-1"), /Work in background/);
  await message.fill("/side Inspect detail");
  await click("Ask in side chat");
  await click("Send question");
  await click("Agent activity");
  const tasks = page.getByRole("region", { name: "Agent activity" });
  await tasks.getByRole("button", { name: /Side chat.*Running/ }).waitFor();
  await tasks.getByRole("button", { name: /Thread.*Running/ }).waitFor();
  await click("Agent activity");
  writeFileSync(join(home, "release-2"), "");
  await panel.getByText("Reply number 2").waitFor();
  assert.match(
    read("message-2"),
    /Parent task.*Reply number 0.*Inspect detail/s,
  );
  assert.doesNotMatch(read("message-2"), /Work in background|\/side/);
  await button("Queue follow-up").waitFor();
  writeFileSync(join(home, "release-1"), "");
  await see("Reply number 1");
  await click("Close side chat");
  assert.doesNotMatch(
    await page.locator(".sidebar").innerText(),
    /Inspect detail/,
  );
  await message.fill("My unsent draft");

  async function quote() {
    await page
      .getByText("Reply number 0", { exact: true })
      .dblclick({ position: { x: 12, y: 9 } });
    await click("Ask in side chat");
    assert.equal(await side.inputValue(), "> Reply\n\n");
    assert.match(await message.innerText(), /My unsent draft/);
  }

  await quote();
  await click("Close side chat");
  await panel.waitFor({ state: "hidden" });
  await quote();
  assert.equal(
    await panel.getByRole("navigation").getByRole("button").count(),
    2,
  );
  await side.pressSequentially("Why exactly?");
  await click("Send side message");
  await click("Send question");
  await panel.getByText("Reply number 3").waitFor();
  assert.match(read("message-3"), /> Reply\s+Why exactly/);
  assert.equal(await side.inputValue(), "");
  await click("Add to chat");
  assert.match(await message.innerText(), /My unsent draft.+/);
  assert.equal(read("turns"), "0\n1\n2\n3");
  await click("Close side chat");
  await page.reload();
  await see("Reply number 1");
  await click("Thread options");
  await click("Side chats");
  await page.getByRole("dialog").getByText("Inspect detail").click();
  await panel.getByText("Reply number 2").waitFor();
  await click("Open in main view");
  await see("Reply number 2");
  assert.equal(
    await page.getByText("Reply number 0", { exact: true }).count(),
    0,
  );
  await click("Back to Parent task");
  await see("Reply number 1");
  assert.match(await message.innerText(), /My unsent draft/);
  await send();
  await see("Reply number 4");
  assert.doesNotMatch(read("message-4"), /Inspect detail|Reply number 2/);
  await message.fill("/btw One more");
  await message.press("Enter");
  await click("Send question");
  await panel.getByText("Reply number 5").waitFor();
  await click("Delete side chat");
  await click("Delete conversation");
  await panel.waitFor({ state: "hidden" });
  await click("Thread options");
  await click("Side chats");
  assert.doesNotMatch(await page.getByRole("dialog").innerText(), /One more/);
  await page
    .getByRole("dialog")
    .getByText("Inspect detail")
    .click({ modifiers: ["ControlOrMeta"] });
  await see("Reply number 2");
  await panel.waitFor({ state: "hidden" });
  await click("Back to Parent task");
  await click("Thread options");
  await click("Side chats");
  await page
    .getByRole("dialog")
    .getByText("Inspect detail")
    .click({ button: "middle" });
  await button("Back to Parent task").waitFor();
  await panel.waitFor({ state: "hidden" });
  await click("Back to Parent task");
  await page.setViewportSize({ width: 393, height: 852 });
  await button("Show sidebar").waitFor();
  await click("Thread options");
  await click("Side chats");
  await page.getByRole("dialog").getByText("Inspect detail").click();
  await button("Back to Parent task").waitFor();
  await panel.waitFor({ state: "hidden" });
  await click("Back to Parent task");
  await page.setViewportSize({ width: 1360, height: 875 });
  await button("Hide sidebar").waitFor();
  await click("Settings");
  await click("Chat");
  const name = "Open side chats in main view";
  await page.getByRole("switch", { name }).click();
  await page.getByRole("switch", { name, checked: true }).waitFor();
  await click("Close");
  await page.reload();
  await click("Thread options");
  await click("Side chats");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "New side chat" })
    .click();
  await button("Back to Parent task").waitFor();
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open note.txt");
  await field("Edit note.txt").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Keep my file edits");
  await see("Unsaved");
  await click("Activity");
  await click("Back to Parent task");
  await click("Thread options");
  await click("Side chats");
  await page
    .getByRole("dialog")
    .getByText("Side chat", { exact: true })
    .click();
  await click("Thread options");
  await click("Delete side chat");
  assert.equal(await button("Delete conversation").isEnabled(), false);
  await click("Cancel");
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open note.txt");
  await click("Save file");
  await button("Reload file").waitFor();
  assert.equal(
    readFileSync(join(read("paths").split("\n")[0], "note.txt"), "utf8"),
    "Keep my file edits",
  );
  await click("Activity");
  await click("Back to Parent task");
  await click("Thread options");
  await click("Side chats");
  await page.getByRole("dialog").getByText("Inspect detail").click();
  await button("Back to Parent task").waitFor();
  await panel.waitFor({ state: "hidden" });
  assert.equal(new Set(read("paths").split("\n")).size, 1);
  await click("Back to Parent task");
  await click("Thread options");
  await click("Subagents");
  await page.getByLabel("Subagent task").fill("Independent review");
  await click("Delegate task");
  const jobs = page.getByRole("dialog", { name: "Subagents" });
  await jobs.getByText("completed", { exact: true }).waitFor();
  assert.equal(new Set(read("paths").split("\n")).size, 2);
  await click("Return findings");
  await click("Close");
  await page.reload();
  await page
    .locator(".sidebar")
    .getByText("Parent task", { exact: true })
    .click();
  await click("Thread options");
  await click("Subagents");
  await jobs.getByText("Independent review", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Concurrent side chats, selected passage drafts, references, reopen, full view, aliases and cleanup passed.",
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
