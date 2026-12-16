import { chooseProvider } from "./modelControls.ts";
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

const home = mkdtempSync(join(tmpdir(), "factory-code-activity-"));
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

const buildLog =
  "Compiled 4 modules\n" +
  Array.from({ length: 32 }, (_, i) => "Module " + (i + 1)).join("\n");

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
set -eu
cat > "$FACTORY_CODE_HOME/input"
wait_for() {
  n=0
  while [ ! -f "$FACTORY_CODE_HOME/$1" ] && [ "$n" -lt 500 ]; do
    n=$((n+1))
    sleep 0.05
  done
}
if [ -f "$FACTORY_CODE_HOME/fail" ]; then
  wait_for failure
  echo "Build failed in background" >&2
  exit 1
fi
wait_for ready
echo '{"type":"item.completed","item":{"type":"agent_message","phase":"commentary","text":"Checking the build."}}'
wait_for tools
echo '{"type":"item.started","item":{"id":"a","type":"command_execution","command":"pnpm build","status":"in_progress"}}'
wait_for update
echo '{"type":"item.updated","item":{"id":"a","type":"command_execution","aggregated_output":"Compiling files"}}'
wait_for finish
printf '%s\\n' '{"type":"item.completed","item":{"id":"a","type":"command_execution","exit_code":0,"aggregated_output":${JSON.stringify(buildLog)},"status":"completed"}}'
echo '{"type":"item.completed","item":{"id":"b","type":"command_execution","command":"pnpm lint","exit_code":2,"aggregated_output":"Line 3 has an error","status":"failed"}}'
echo "updated after lint" > note.txt
echo "other unrelated change" > extra.txt
echo '{"type":"item.completed","item":{"id":"c","custom":"unabridged metadata","type":"file_change","changes":[{"path":"note.txt","kind":"add"}],"status":"completed"}}'
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Ready for a review."}}'
echo '{"type":"turn.completed"}'
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
cat > "$FACTORY_CODE_HOME/next"
echo '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"a","name":"Bash","input":{"command":"node check.mjs"}}]}}'
echo '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"a","content":"Claude checks passed"}]}}'
echo '{"type":"result","result":"Independent review finished."}'
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_TOOL_PAYLOADS: "1",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();

const context = await browser.newContext({
  viewport: { width: 1360, height: 875 },
});

await context.grantPermissions(["clipboard-read", "clipboard-write"]);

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

  async function send() {
    await click("Send request");
  }

  const release = (key: string) => writeFileSync(join(home, key), "");
  const mode = page.getByRole("combobox", { name: "Tool calls in chat" });

  const speech = page.getByRole("combobox", {
    name: "Screen reader announcements",
  });

  const settings = async () => {
    await click("Settings");
    await click("Chat");
  };

  const display = async (name: string) => {
    await settings();
    await mode.selectOption(name);
    await page.keyboard.press("Escape");
  };

  const live = page.locator(".activity-speech");

  const heard = async (text: string) =>
    live.filter({ hasText: text }).waitFor({ state: "attached" });

  await settings();
  await speech.selectOption("Everything");
  await page
    .getByRole("switch", { name: "Screen reader window title" })
    .click();
  await page.keyboard.press("Escape");
  await message.fill("Build and check");
  await send();
  await page.waitForFunction(() =>
    document.title.startsWith("Working · Build and check"),
  );
  await heard("Working");
  release("ready");
  await see("Checking the build.");
  await heard("Checking the build.");
  release("tools");
  await heard("pnpm build");
  await page.getByText("1 tool call", { exact: true }).click();
  await page.getByRole("main").getByText("Running", { exact: true }).click();
  release("update");
  await see("Compiling files");
  await display("Hide successful");
  await see("1 tool call");
  await display("Hide all");
  await see("Thinking…");
  await see("Checking the build.");
  assert.equal(await page.getByText("1 tool call", { exact: true }).count(), 0);
  await display("Zen");
  await see("Thinking…");
  assert.equal(
    await page.getByText("Checking the build.", { exact: true }).count(),
    0,
  );
  release("finish");
  await see("Ready for a review.");
  await heard("Done");
  await page.waitForFunction(() =>
    document.title.startsWith("Build and check · plain"),
  );
  await page.reload();
  await see("Ready for a review.");
  assert.equal(
    await page.getByText("3 tool calls", { exact: true }).count(),
    0,
  );
  await page
    .getByText("Ready for a review.", { exact: true })
    .dblclick({ position: { x: 12, y: 9 } });
  await button("Cite selection").waitFor();
  await page.keyboard.press("Control+Shift+f");
  assert.equal(await field("Find in thread").inputValue(), "Ready");
  await field("Find in thread").fill("Compiled 4");
  await see("Compiled 4");
  const expand = page.getByRole("checkbox", { name: "Expand output" });
  const log = page.locator(".tool-output").filter({ hasText: "Module 32" });
  await expand.waitFor();
  assert(await log.evaluate((el) => el.scrollHeight > el.clientHeight));
  await expand.check();
  assert(await log.evaluate((el) => el.scrollHeight === el.clientHeight));
  await click("Copy output");
  await button("Copied").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    buildLog,
  );
  await expand.uncheck();
  await click("Copy command");
  await page.waitForFunction(
    async () => (await navigator.clipboard.readText()) === "pnpm build",
  );
  await see("Checking the build.");
  await field("Find in thread").fill("pnpm");
  await see("1 of 2");
  await field("Find in thread").press("Enter");
  await see("2 of 2");
  await see("Exit code 2");
  const find = field("Find in thread");
  await message.focus();
  await page.keyboard.press("Control+Shift+f");
  await find.and(page.locator(":focus")).waitFor();
  assert.equal(await find.inputValue(), "pnpm");
  assert.deepEqual(
    await find.evaluate((input: HTMLInputElement) => [
      input.selectionStart,
      input.selectionEnd,
    ]),
    [0, 4],
  );
  await find.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await see("2 of 2");
  await find.press("Shift+Enter");
  await see("1 of 2");
  await click("Clear thread search");
  await find.and(page.locator(":focus")).waitFor();
  assert.equal(await find.inputValue(), "");
  await find.fill("   ");
  assert.equal(await page.getByText("No matches", { exact: true }).count(), 0);
  await find.fill("no-such-command");
  await see("No matches");
  await page.keyboard.press("Escape");
  await field("Find in thread").waitFor({ state: "hidden" });
  await display("Hide successful");
  await page.getByText("1 tool call", { exact: true }).click();
  await page.getByText("Failed", { exact: true }).click();
  await see("Line 3 has an error");
  assert.equal(await expand.count(), 0);
  assert.equal(
    await page.getByText("Compiled 4 modules", { exact: false }).count(),
    0,
  );
  await display("Show all");
  const edits = page.getByText("Edit · note.txt", { exact: true });

  if (!(await edits.last().isVisible()))
    await page.getByText("3 tool calls", { exact: true }).click();
  await edits.last().click();

  if (process.env.ACTIVITY_SCREENSHOT)
    await page.screenshot({ path: process.env.ACTIVITY_SCREENSHOT });
  await page.route("**/api/tool-record", (route) => route.abort(), {
    times: 1,
  });
  const inspect = page.getByText("Inspect edit snapshot", { exact: true });
  await inspect.click();
  await see("Tool record unavailable. Reopen to retry.");
  await inspect.click();
  await inspect.click();
  const record = page.locator("pre").filter({ hasText: "unabridged metadata" });
  await record.waitFor();
  assert.match(await record.innerText(), /updated after lint/);
  assert.doesNotMatch(await record.innerText(), /unrelated change/);
  await click("Open file diff");
  await page
    .getByText("updated after lint", { exact: false })
    .first()
    .waitFor();
  assert.equal(await button("Collapse extra.txt").count(), 0);
  await click("Show entire turn");
  await button("Collapse extra.txt").waitFor();
  await click("Activity");
  await chooseProvider(page, "claude-code");
  await message.fill("Review the build");
  await send();
  await see("Independent review finished.");
  await page.getByText("1 tool call", { exact: true }).click();
  await page.getByText("Succeeded", { exact: true }).last().click();
  await see("Claude checks passed");
  const history = readFileSync(join(home, "next"), "utf8");
  assert.match(history, /Ready for a review/);
  assert.match(history, /"kind":"command","status":"failed","exit":2/);
  assert.doesNotMatch(
    history,
    /Compiled 4 modules|Line 3 has an error|Checking the build/,
  );
  await page.setViewportSize({ width: 390, height: 810 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.setViewportSize({ width: 1360, height: 875 });
  await chooseProvider(page, "codex");
  release("fail");
  await message.fill("Run another check");
  await send();
  await button("Stop").waitFor();
  await click("Toggle thread details");
  await click("Browse files");
  await field("Find file").waitFor();
  await page.setViewportSize({ width: 390, height: 810 });
  release("failure");
  await page.getByTitle("1 failed", { exact: true }).waitFor();
  await page.keyboard.press("Control+Alt+n");
  await message.fill("Unrelated task");
  await page.reload();
  await message.getByText("Unrelated task").waitFor();
  await click("Agent activity");
  await page
    .getByRole("region", { name: "Agent activity" })
    .getByRole("button", { name: /Build and check.*Failed/ })
    .click();
  await page
    .getByText(/Build failed in background/)
    .first()
    .waitFor();
  await button("Agent activity").waitFor({ state: "hidden" });
  await page.keyboard.press("Control+Alt+n");
  await message.getByText("Unrelated task").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Live tool updates, speech status, visibility, search, recovery, turn diff and Claude follow-up passed.",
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
