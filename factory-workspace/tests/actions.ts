import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { createServer } from "node:http";
import { Predicate } from "effect";
import { chromium } from "playwright";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "../server/adapters/sqlite.ts";
import { git, inspect } from "../server/adapters/workspace.ts";

const home = realpathSync(
  mkdtempSync(join(tmpdir(), "factory-code-actions demo-")),
);

const store = openStore(home, []);

const repo = join(home, "action repo");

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
  "Initial",
);

store.put(inspect("local", repo));

const config = join(repo, "t3.json");

const app = createServer((_, res) => res.end("Preview ready"));

app.listen(0, "127.0.0.1");

await once(app, "listening");

const address = app.address();

assert(address && !Predicate.isString(address));

const preview = "http://127.0.0.1:" + address.port + "/";

store.close();

const scripts = [
  {
    name: "Prepare",
    command:
      'echo preparing > "$FACTORY_CODE_HOME/started"; while [ ! -f "$FACTORY_CODE_HOME/release" ]; do sleep .1; done; echo ready > prepared',
    runOnWorktreeCreate: true,
    async: false,
  },
  {
    name: "Watch",
    command: 'sleep 120 & echo $! > "$FACTORY_CODE_HOME/child"; wait',
    runOnWorktreeCreate: true,
    stopOnSettle: true,
    previewUrl: preview + "watch",
    autoOpenPreview: true,
  },
  {
    name: "Cleanup",
    command: 'pwd -P >> "$FACTORY_CODE_HOME/cleanup"',
    runOnSettle: true,
  },
];

writeFileSync(config, JSON.stringify({ scripts }));

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
cat >/dev/null
test -f prepared
echo "$@" > "$FACTORY_CODE_HOME/last-args"
pwd -P >> "$FACTORY_CODE_HOME/directories"
if [ ! -f note.txt ]; then echo "first line" > note.txt; fi
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Local agent finished"}}' '{"type":"turn.completed"}'
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
    FACTORY_CODE_PORT: "0",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1370, height: 875 } });

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

page.setDefaultTimeout(10000);

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = (name: string) => button(name).click();
  const field = page.getByRole("textbox", { name: "Message", exact: true });
  const dialog = page.getByRole("dialog");

  const inDialog = (name: string) =>
    dialog.getByRole("button", { name, exact: true });

  const read = (name: string) => readFileSync(join(home, name), "utf8").trim();

  async function until(test: () => boolean) {
    for (let i = 0; i < 150; i++) {
      if (test()) return;
      await delay(50);
    }

    assert.fail("Timed out waiting for " + test.toString());
  }

  const has = (name: string) => existsSync(join(home, name));

  const launch = async (message: string) => {
    await field.fill(message);
    await click("Send request");
  };

  await page.goto(url);
  await click("Settings");
  await click("Projects");
  await click("Project actions");
  await click("Import t3.json");
  await dialog.getByText("Setup before agent").waitFor();
  assert(!has("started"));
  await click("Approve import");
  await click("New action");
  await page.getByLabel("Action name", { exact: true }).fill("Build");
  await page
    .getByLabel("Command", { exact: true })
    .fill('pwd -P >> "$FACTORY_CODE_HOME/manual"; echo "Built here"');
  await page
    .getByLabel("Shortcut", { exact: true })
    .selectOption("mod+alt+shift+1");
  await page.getByLabel("Preview URL", { exact: true }).fill(preview);
  await page.getByRole("switch", { name: "Open preview on launch" }).click();

  if (process.env.ACTION_SHOT)
    await page.screenshot({ path: process.env.ACTION_SHOT });
  await click("Save action");
  await click("Move Build up");
  await dialog
    .locator(".script-card")
    .nth(2)
    .getByText("Build", { exact: true })
    .waitFor();
  await click("Close");
  writeFileSync(
    config,
    JSON.stringify({
      scripts: [
        { ...scripts[0], command: 'touch "$FACTORY_CODE_HOME/unreviewed"' },
      ],
    }),
  );
  await page.reload();
  await launch("Check project actions");
  await until(() => has("started"));
  assert(!has("directories") && !has("child"));
  writeFileSync(join(home, "release"), "ok");
  await page.getByText("Run completed", { exact: true }).waitFor();
  await until(() => has("child") && Number(read("child")) > 1);
  const child = Number(read("child"));
  assert(child > 1);
  process.kill(child, 0);
  assert(!has("unreviewed"));
  assert.notEqual(read("directories"), repo);
  await page.waitForFunction(
    (url) =>
      Array.from(document.querySelectorAll("input")).some(
        (i) => i.value === url,
      ),
    preview + "watch",
  );
  await click("Hide browser");
  await page.keyboard.press("Control+Alt+Shift+1");
  await page.getByText("Build · Exit 0", { exact: true }).waitFor();
  const bar = page.getByRole("textbox", { name: "Browser address" });
  await bar.waitFor();
  await page.waitForFunction(
    (url) =>
      Array.from(document.querySelectorAll("input")).some(
        (i) => i.value === url,
      ),
    preview,
  );
  await click("Hide browser");
  assert.equal(read("manual"), read("directories"));
  await click("Close action output");
  await page.getByText("Watch · Running", { exact: true }).waitFor();
  await click("Thread options");
  await click("Settle thread");
  await until(() => has("cleanup") && read("cleanup").length > 0);
  await button("Hide terminal").waitFor({ state: "hidden" });
  assert.equal(read("cleanup"), read("directories"));
  await until(() => {
    try {
      process.kill(child, 0);

      return false;
    } catch {
      return true;
    }
  });
  await click("Thread options");
  await click("Reopen thread");
  await click("Toggle thread details");
  await click("Project actions");
  await click("Manage actions");
  await inDialog("Delete Watch").click();
  await click("Delete action");
  await inDialog("Edit Prepare").click();
  await page
    .getByLabel("Command", { exact: true })
    .fill("echo 'Setup failed'; exit 7");
  await click("Save action");
  await inDialog("Edit Prepare").waitFor();
  assert.equal(await inDialog("Edit Watch").count(), 0);
  await click("Close");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true })
    .click({ modifiers: ["Shift"] });
  await launch("Fails during setup");
  await page
    .getByText(/Prepare failed with exit code 7/)
    .first()
    .waitFor();
  assert.equal(read("directories").split("\n").length, 1);
  await click("Toggle thread details");
  await click("Project actions");
  await click("Manage actions");
  await dialog
    .getByRole("button", { name: /Prepare · Shell .*Exit 7/ })
    .click();
  await page.getByText("Prepare · Exit 7", { exact: true }).waitFor();
  await click("Close action output");
  assert.deepEqual(errors, []);
  console.log(
    "Project actions, worktree setup, preview, child process cleanup and error output passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error((await page.locator("body").innerText()).slice(-1400), errors);
  throw e;
} finally {
  app.close();
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
