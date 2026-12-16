import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "playwright";
import { git } from "../server/adapters/workspace.ts";

// Exercise the real T3 shell and its origin boundary with disposable data and a scripted worker.
const home = mkdtempSync(join(tmpdir(), "factory-t3-"));
const repo = join(home, "fixture");
const runtime = join(home, "factories");

mkdirSync(repo);

cpSync("starter", join(repo, "factory"), { recursive: true });

git(repo, "init", "-b", "main");

git(repo, "add", "factory");

git(
  repo,
  "-c",
  "user.name=Demo",
  "-c",
  "user.email=demo@example.org",
  "commit",
  "-m",
  "Fixture",
);

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
[ -n "\${FACTORY_CODE_HOME:-}" ] || exit 1
case "$1" in debug|--help|--version) exit 0;; esac
cat >/dev/null
touch "$FACTORY_CODE_HOME/started"
until [ -e "$FACTORY_CODE_HOME/release" ]; do sleep 0.1; done
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Offline fixture plan"}}'
`,
  { mode: 0o755 },
);

const browser = await chromium.launch();

const runner = spawn(
  process.execPath,
  ["scripts/dev-runner.ts", "dev", "--no-seed", "--home-dir", home],
  {
    cwd: resolve(".."),
    env: {
      ...process.env,
      PATH: home + ":" + process.env.PATH,
      T3CODE_DEV_SEED: "0",
    },
    stdio: ["ignore", "pipe", "inherit"],
  },
);

const lines = createInterface({ input: runner.stdout });
const deadline = setTimeout(() => runner.kill(), 180_000);

try {
  let url = "";

  for await (const line of lines) {
    const pairing = /pairingUrl: (http:\/\/127\.0\.0\.1:\d+\/\S+)/.exec(line);

    if (pairing) {
      url = pairing[1];
      break;
    }
  }

  assert.ok(url, "The local T3 server did not start.");
  runner.stdout.resume();
  const page = await browser.newPage();

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const workspace = page.frameLocator('iframe[title="Factory workspace"]');

  const inside = (name: string) =>
    workspace.getByRole("button", { name, exact: true });

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await button("Start")
    .or(button("Factories"))
    .first()
    .waitFor({ timeout: 60000 });

  if (await button("Start").isVisible()) await button("Start").click();
  await button("Factories").click();
  await button("Factory workspace").click();
  await inside("Add project").first().click();
  await workspace
    .getByRole("textbox", { name: "~/Projects/my-app" })
    .fill(repo);
  await workspace
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  await inside("View factory workflow").getByText("Factory ready").waitFor();
  await workspace
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Check offline fixture");
  await inside("Send request").click();
  await workspace
    .getByRole("status")
    .filter({ hasText: "Running" })
    .first()
    .waitFor();
  await button("Back to chat").click();

  const activity = page.getByRole("button", { name: /Agent activity/ });
  const composer = page.getByRole("textbox", { name: /Message/ }).first();

  await activity.waitFor();
  await composer.fill("Unrelated T3 draft");
  writeFileSync(join(runtime, "release"), "1");
  await page.reload();
  await activity.click();
  await page.getByText("waiting", { exact: true }).waitFor();
  assert.ok(existsSync(join(runtime, "started")));
  await button("Inspect").click();
  await inside("Approve & continue").waitFor();
  await button("Back to chat").click();
  assert.equal(await composer.innerText(), "Unrelated T3 draft");
  await button("Open factory draft").click();
  await workspace
    .getByRole("textbox", { name: "Message", exact: true })
    .getByText("Unrelated T3 draft")
    .waitFor();
  await workspace
    .getByRole("combobox", { name: "Workflow" })
    .selectOption("pstack");
  await inside("Set as project default").click();
  await inside("Reset project default").waitFor();
  await button("Back to chat").click();
  await page.reload();
  await button("Factories").click();
  await page
    .getByRole("dialog", { name: "Factories" })
    .getByText("PStack", { exact: true })
    .waitFor();
  assert.equal(git(repo, "status", "--short"), "");
  console.log(
    "T3 draft handoff, PStack defaults, background execution and approval recovery passed.",
  );
} finally {
  clearTimeout(deadline);
  lines.close();
  await browser.close();

  if (runner.exitCode === null && runner.signalCode === null) {
    const stopped = once(runner, "exit");
    runner.kill();
    await stopped;
  }

  rmSync(home, { recursive: true, force: true });
}
