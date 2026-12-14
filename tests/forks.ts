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

const home = mkdtempSync(join(tmpdir(), "factory-code-forks-"));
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
cat > "$FACTORY_CODE_HOME/message-$turn"
echo "$@" > "$FACTORY_CODE_HOME/args-$turn"
if [ "$turn" = "0" ]; then
  echo "Original" > first.txt
elif [ "$turn" = "1" ]; then
  echo "Changed in parent" > second.txt
else
  grep -q "Changed in parent" second.txt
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
    await click("Start run");
  }

  await message.fill("Create files");
  await send();
  await see("Reply number 0");
  await message.fill("Revise one file");
  await send();
  await see("Reply number 1");
  const read = (name: string) => readFileSync(join(home, name), "utf8").trim();
  const related = page.getByRole("navigation", { name: "Related threads" });

  const visit = async (name: RegExp) =>
    related.getByRole("button", { name }).click();

  await message.fill("Parent unsent draft");
  await click("Fork from reply 1");
  await page
    .getByRole("dialog")
    .getByText("Reply number 0", { exact: true })
    .waitFor();
  await field("New thread title").fill("Explore an alternative");
  await click("Create fork");
  await see("Fork starts here");
  await related.getByText("Forked from").waitFor();
  assert.equal(
    await page.getByText("Reply number 1", { exact: true }).count(),
    0,
  );
  assert.equal(await message.innerText().then((s) => s.trim()), "");
  assert.equal(read("turns"), "0\n1");
  await click("Review turn 1");
  await button("Collapse first.txt").waitFor();
  assert.equal(await button("Collapse second.txt").count(), 0);
  await click("Activity");
  await message.fill("Alternative approach");
  await send();
  await see("Reply number 2");
  const fork = read("message-2");
  assert.match(fork, /Create files/);
  assert.match(fork, /Reply number 0/);
  assert.match(fork, /Alternative approach/);
  assert.doesNotMatch(
    fork,
    /Revise one file|Reply number 1|Parent unsent draft/,
  );
  await visit(/Forked from/);
  await message.getByText("Parent unsent draft").waitFor();
  await see("Reply number 1");
  assert.equal(
    await page.getByText("Reply number 2", { exact: true }).count(),
    0,
  );
  await visit(/Explore an alternative/);
  await see("Reply number 2");
  await click("Thread options");
  await click("New thread in this worktree");
  await field("New thread title").fill("Separate task");
  await click("Create thread");
  await see("New conversation");
  assert.equal(await page.getByText(/Reply number/).count(), 0);
  await message.fill("Check common files");
  await send();
  await see("Reply number 3");
  assert.doesNotMatch(
    read("message-3"),
    /Create files|Alternative approach|Reply number/,
  );
  assert.equal(new Set(read("paths").split("\n")).size, 1);
  await page.reload();
  await see("Reply number 3");
  await visit(/Started from/);
  await see("Reply number 2");
  await page.keyboard.press("Control+k");
  await field("Search commands and threads").fill("fork this thread");
  await click("Fork this thread");
  await field("New thread title").fill("Nested fork");
  await click("Create fork");
  await see("Fork starts here");
  await see("Reply number 2");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /Active · Create files.*3/ })
    .waitFor();
  assert.equal(read("turns"), "0\n1\n2\n3");
  await visit(/Forked from/);
  await click("Merge back to Create files");
  await message.getByText("Parent unsent draft").waitFor();
  await click("Review fork context");
  const context = page.getByRole("dialog");
  assert.match(await context.innerText(), /Alternative approach/);
  assert.match(await context.innerText(), /Reply number 2/);
  assert.doesNotMatch(
    await context.innerText(),
    /Reply number 0|Reply number 1/,
  );
  await click("Remove context");
  await button("Review fork context").waitFor({ state: "hidden" });
  await visit(/Explore an alternative/);
  await click("Merge back to Create files");
  await button("Review fork context").waitFor();
  await page.reload();
  await click("Review fork context");
  await click("Keep context");
  await message.fill("Use those findings");
  await send();
  await see("Reply number 4");
  assert.match(read("message-4"), /Reply number 2.*Use those findings/s);
  assert.equal(await button("Review fork context").count(), 0);
  await message.fill("Any other thoughts");
  await send();
  await see("Reply number 5");
  assert.doesNotMatch(read("message-5"), /Alternative approach|Reply number 2/);
  assert.deepEqual(errors, []);
  console.log(
    "Historical and nested forks, related threads, source draft, inherited checkpoints, shared files, fresh conversation and one-time merge back passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
