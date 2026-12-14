import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  readFileSync,
  realpathSync,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-context-"));
const repo = join(home, "plain");

mkdirSync(repo);

git(repo, "init", "-b", "main");

git(repo, "remote", "add", "origin", "https://github.com/acme/demo.git");

mkdirSync(join(repo, "docs"));

writeFileSync(join(repo, "docs/foo bar.md"), "Original document");

writeFileSync(join(repo, "docs/foo2.md"), "Second document");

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

writeFileSync(join(repo, "docs/foo bar.md"), "Uncommitted edit");

writeFileSync(
  join(home, "gh"),
  `#!/bin/sh
echo "$@" > "$FACTORY_CODE_HOME/github-args"
echo '[{"number":42,"title":"Fix the parser","state":"closed","merged_at":"yesterday"},{"number":90,"title":"Update docs","state":"open","merged_at":null}]'
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
file="$FACTORY_CODE_HOME/turns"
touch "$file"
turn=$(wc -l < "$file" | tr -d ' ')
echo "$turn" >> "$file"
cat > "$FACTORY_CODE_HOME/message-$turn"
if [ "$turn" = "0" ]; then
 printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Earlier private reply"}}'
else
 "${process.execPath}" "${join(import.meta.dirname, "context-client.ts")}" "$turn" "$@"
 if [ "$turn" = "1" ]; then
  while [ ! -e "$FACTORY_CODE_HOME/release" ]; do sleep 0.05; done
 fi
fi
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
  await field("Default model").fill("known-model");
  await message.fill("Prior work");
  await click("Send request");
  await click("Start run");
  await see("Earlier private reply");

  const source = page
    .getByRole("complementary")
    .getByRole("button", { name: /Prior work/ });

  const id = await source.getAttribute("data-thread-id");
  assert(id);
  await click("New thread");
  await field("Default model").fill("next-model");
  await message.click();
  const option = (name: RegExp) => page.getByRole("option", { name });
  const type = (text: string) => page.keyboard.type(text);

  const end = async () => {
    await message.focus();
    await message.press("ControlOrMeta+End");
  };

  await type("Check @foo");
  await option(/foo bar/).waitFor();

  if (process.env.CONTEXT_SCREENSHOT)
    await page.screenshot({ path: process.env.CONTEXT_SCREENSHOT });
  await message.press("ArrowDown");
  await page.getByRole("option", { name: /foo2/, selected: true }).waitFor();
  await message.press("ArrowUp");
  await message.press("Tab");
  await message.press("ControlOrMeta+a");
  await message.press("ControlOrMeta+c");
  await message.fill("");
  await message.press("ControlOrMeta+v");
  await click("@foo bar.md");
  await see("Original document");
  await click("Done");
  await end();
  await type("@plain");
  await option(/plain.*project/).click();
  await button("@plain").waitFor();
  await type("@known");
  await option(/known-model.*model/).click();
  assert.equal(await field("Default model").inputValue(), "next-model");
  await type("#4");
  await option(/#42.*merged/).waitFor();
  await message.press("Enter");
  await button("#42").waitFor();
  assert.match(
    readFileSync(join(home, "github-args"), "utf8"),
    /repos\/acme\/demo\/pulls\?state=all/,
  );
  await type("@prior");
  await option(/Prior work.*thread/).click();
  await click("@Prior work");
  await see("Earlier private reply");
  await click("Done");
  await end();
  await message.press("Control+s");
  await button("@Prior work").waitFor({ state: "hidden" });
  await message.press("Control+s");
  await button("@Prior work").waitFor();
  await click("Send request");
  await page
    .getByRole("dialog")
    .getByText(/Agent can read/)
    .waitFor();
  await click("Start run");
  await button("Queue follow-up").waitFor();
  await message.fill("Next ");
  await end();
  await message.evaluate((el, id) => {
    const data = new DataTransfer();
    data.setData("text/plain", location.origin + "/#threads/" + id);
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  }, id);
  await message.getByRole("button", { name: "@Prior work" }).waitFor();
  await click("Queue follow-up");
  await click("Allow and queue");
  await click("Pause queue");
  await click("Edit queued message 1");
  const queued = field("Queued message");
  await queued.press("ControlOrMeta+End");
  await type(" #parser");
  await option(/#42/).waitFor();
  await queued.press("Escape");
  await option(/#42/).waitFor({ state: "hidden" });
  await queued.press("Backspace");
  await option(/#42/).click();
  await queued.getByRole("button", { name: "#42" }).waitFor();
  await click("Save message");
  writeFileSync(join(home, "release"), "ok");
  await see("Scoped read 1");
  await click("Resume queue");
  await see("Scoped read 2");
  const first = readFileSync(join(home, "message-1"), "utf8");
  const second = readFileSync(join(home, "message-2"), "utf8");
  assert(second.includes("https://github.com/acme/agent/pull/90"));
  await click("Review watch");
  await page.getByText(/incur model costs/).waitFor();
  await click("Cancel");
  assert.equal(await button("Stop watching · acme/agent#90").count(), 0);
  await button("Unlink from thread · acme/agent#90").waitFor();
  await page.keyboard.press("Escape");
  assert(first.includes('@file("docs/foo bar.md")'));
  assert(
    first.includes("@project(" + JSON.stringify(realpathSync(repo)) + ")"),
  );
  assert(first.includes("@model(known-model:codex)"));
  assert(first.includes("https://github.com/acme/demo/pull/42"));
  assert.doesNotMatch(first, /Earlier private reply/);
  await source.dragTo(message);
  await message.getByRole("button", { name: "@Prior work" }).waitFor();
  await click("Settings");
  await click("Chat");
  await page.getByRole("switch", { name: "Rich text composer" }).click();
  await page
    .getByRole("switch", { name: "Rich text composer", checked: false })
    .waitFor();
  await page.keyboard.press("Escape");
  assert((await message.inputValue()).includes("@thread(" + id + ")"));
  await message.fill("@foo");
  await option(/foo bar/).click();
  assert.equal(await message.inputValue(), '@file("docs/foo bar.md") ');
  await message.fill("No context");
  await click("Send request");
  await click("Start run");
  await see("No thread tool");
  assert.deepEqual(errors, []);
  console.log(
    "Context suggestions, previews, links, drag, stashing, queued edits and per-turn MCP access passed",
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
