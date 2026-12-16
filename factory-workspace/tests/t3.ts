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
declare const window: Window & {
  t3dev?: {
    replayScenarios: () => readonly string[];
    replay: (scenario: string) => Promise<string>;
  };
};

async function exercise(enabled: boolean) {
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
        T3CODE_DISABLED_PLUGINS: enabled ? "" : "factory",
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
    page.setDefaultTimeout(60000);
    const composer = page.getByRole("textbox", { name: /Message/ }).first();

    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });

    const workspace = page.frameLocator('iframe[title="Factory workspace"]');

    const inside = (name: string) =>
      workspace.getByRole("button", { name, exact: true });

    await page.goto(url, { waitUntil: "domcontentloaded" });
    await button("Start").or(composer).first().waitFor({ timeout: 60000 });

    if (await button("Start").isVisible()) await button("Start").click();
    await composer.waitFor();

    if (!enabled) {
      await page.waitForFunction(() =>
        window.t3dev?.replayScenarios().includes("command-output"),
      );
      await page.evaluate(() => window.t3dev?.replay("command-output"));
      await page
        .getByText("The command printed one JSON line.")
        .first()
        .waitFor();
      assert.equal(await button("Factories").count(), 0);
      assert.equal(await button("Open factory draft").count(), 0);
      assert.equal(
        await page.locator('iframe[title="Factory workspace"]').count(),
        0,
      );
      assert.equal(existsSync(runtime), false);
      console.log(
        "T3 replay completed without Factory controls, frame or data directory.",
      );

      return;
    }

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
    await button("Back to chat").click();
    await button("Choose a workflow for this draft").click();
    await page.getByRole("menuitem", { name: "PStack" }).click();
    await inside("Set as project default").waitFor();
    const workflow = workspace.getByRole("combobox", { name: "Workflow" });
    await workflow
      .getByRole("option", { name: /PStack/, selected: true })
      .waitFor({ state: "attached" });
    await inside("Set as project default").click();
    await inside("Reset project default").waitFor();
    await button("Back to chat").click();
    await page.reload();
    await button("Factories").click();
    await page
      .getByRole("dialog", { name: "Factories" })
      .getByText("PStack", { exact: true })
      .waitFor();
    await button("Back to chat").click();
    await page.goto(new URL("/settings/general", url).href);
    await button("Global defaults").waitFor();
    await button("Global defaults").click();
    await workspace
      .getByRole("combobox", { name: "Apply global factory to" })
      .waitFor();
    await button("Back to chat").click();
    await composer.waitFor();
    assert.equal(git(repo, "status", "--short"), "");
    console.log(
      "Factory drafts, PStack selection, project defaults, Settings, background runs and approval recovery passed.",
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
}

await exercise(false);

await exercise(true);
