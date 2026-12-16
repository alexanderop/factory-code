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
if [ -e "$FACTORY_CODE_HOME/fail" ]; then
  echo 'Fixture worker interrupted' >&2
  exit 1
fi
echo '{"type":"item.started","item":{"type":"command_execution","id":"read","command":"cat README.md"}}'
echo '{"type":"item.updated","item":{"type":"command_execution","id":"read","aggregated_output":"Reading the fixture"}}'
echo '{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}}'
echo '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Drafting the fixture plan"}}}'
until [ -e "$FACTORY_CODE_HOME/release" ]; do sleep 0.1; done
echo '{"type":"item.completed","item":{"type":"command_execution","id":"read","aggregated_output":"Fixture contents","exit_code":0}}'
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
      assert.equal(await button("Workflow · Direct agent").count(), 0);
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

    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill("> Open factory runs");
    await palette.getByText("Open factory runs", { exact: true }).click();
    await button("Factory workspace").click();
    await inside("Show sidebar").click();
    await inside("Add project").first().click();
    await workspace
      .getByRole("textbox", { name: "~/Projects/my-app" })
      .fill(repo);
    await workspace
      .getByRole("dialog")
      .getByRole("button", { name: "Add project", exact: true })
      .click();

    if (await inside("Hide sidebar").isVisible())
      await inside("Hide sidebar").click();
    await inside("View factory workflow").getByText("Factory ready").waitFor();
    await workspace
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("Check offline fixture");
    await inside("Send request").click();
    await page
      .getByRole("status")
      .filter({ hasText: "running" })
      .first()
      .waitFor();
    await button("Blueprint").click();
    await page.getByText("Always", { exact: false }).first().waitFor();
    await button("This run").click();

    const inspector = page.getByRole("complementary", {
      name: "Factory inspector",
    });

    const plan = inspector.getByRole("button", { name: /Plan/i });
    await plan.click();
    await page.locator("summary").filter({ hasText: "cat README.md" }).click();
    await page.getByText("Reading the fixture", { exact: true }).waitFor();
    await page
      .getByText("Drafting the fixture plan", { exact: true })
      .waitFor();
    await button("Definition").click();
    await page.getByText(/Inspect the project and propose/).waitFor();
    await button("Back to run").click();
    await button("Back to chat").click();

    const activity = page.getByRole("button", { name: /Agent activity/ });
    await activity.waitFor();
    await composer.fill("Unrelated T3 draft");
    writeFileSync(join(runtime, "release"), "1");
    await page.reload();
    await activity.click();
    await page.getByText("waiting", { exact: true }).waitFor();
    assert.ok(existsSync(join(runtime, "started")));

    const waiting = page.getByRole("button", {
      name: /Check offline fixture.*waiting/,
    });

    await waiting.click();
    const approve = page.getByRole("button", { name: /Approve & continue/ });
    await approve.waitFor();
    await plan.click();
    await page.locator("summary").filter({ hasText: "cat README.md" }).click();
    await page.getByText("Fixture contents", { exact: true }).waitFor();
    assert.equal(
      await page
        .getByText("Drafting the fixture plan", { exact: true })
        .count(),
      0,
    );
    await button("Result").click();
    await page
      .getByText("Offline fixture plan", { exact: true })
      .first()
      .waitFor();
    await button("Back to run").click();
    await button("Conversation").click();
    assert.equal(await inside("Approve & continue").count(), 0);
    const reason = page.getByRole("textbox", { name: /Reason for/ });
    await page.getByRole("region", { name: "Proceed with this plan?" }).focus();
    await page.keyboard.press("2");
    const reject = page.getByRole("button", { name: /Reject/ });
    await page.getByRole("button", { name: /Reject/, pressed: true }).waitFor();
    await reason.fill("Include the export instructions");
    await button("Back to chat").click();
    await activity.click();
    await waiting.click();
    assert.equal(await reason.inputValue(), "Include the export instructions");
    await reject.click();
    await approve.waitFor({ state: "hidden" });
    await workspace
      .getByText("Rejected · Include the export instructions", { exact: false })
      .first()
      .waitFor();
    await button("Back to chat").click();
    assert.equal(await composer.innerText(), "Unrelated T3 draft");
    await button("Workflow · Direct agent").first().click();
    await page.getByRole("menuitem", { name: "Open factory draft" }).click();
    await workspace
      .getByRole("textbox", { name: "Message", exact: true })
      .getByText("Unrelated T3 draft")
      .waitFor();
    await button("Back to chat").click();
    await button("Workflow · Direct agent").first().click();
    await page.getByRole("menuitem", { name: "PStack" }).click();
    await button("Workflow · PStack").first().click();
    await page.getByRole("menuitem", { name: "Open factory draft" }).click();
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
      .getByRole("region", { name: "Factories" })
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
    await page.keyboard.press("ControlOrMeta+k");
    await palette.getByRole("combobox").fill("> Add project");
    await palette.getByText("Add project", { exact: true }).click();
    await palette.getByText("Local folder", { exact: true }).click();
    await palette.getByRole("combobox").fill(repo);
    await page.keyboard.press("Enter");
    await palette.waitFor({ state: "hidden" });
    await page
      .getByText("Publish repository", { exact: true })
      .filter({ visible: true })
      .first()
      .waitFor();
    await button("Workflow · Direct agent").first().click();
    await page
      .getByRole("menuitem", { name: "Edit project blueprint" })
      .click();
    await button("YAML").click();
    await workspace.locator(".cm-editor").first().waitFor();
    await button("Back to chat").click();
    await composer.fill("Launch from T3");
    await button("Workflow · Direct agent").first().click();
    await page.getByRole("menuitem", { name: "Project factory" }).click();
    await page
      .getByText("New local run · Factory worker and permission defaults")
      .waitFor();
    writeFileSync(join(runtime, "fail"), "1");
    await composer.press("Enter");
    await page.getByText("Retry stage", { exact: true }).click();
    rmSync(join(runtime, "fail"));
    await button("Confirm and continue").click();
    await page.getByRole("button", { name: /Approve & continue/ }).waitFor();
    assert.equal(await plan.count(), 2);
    await plan.first().click();
    await button("Result").click();
    await page
      .getByRole("region", { name: "Plan · #1" })
      .getByText(/Fixture worker interrupted/)
      .waitFor();
    await plan.last().click();
    await button("Result").click();
    await page
      .getByText("Offline fixture plan", { exact: true })
      .first()
      .waitFor();
    await approve.click();
    await inspector
      .getByRole("button", { name: /Review.*completed/i })
      .waitFor();
    await page.getByRole("heading", { name: "Plan · #2" }).waitFor();
    await page.getByText("#1 · Always → Implement", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Latest stage/ }).click();
    await page.getByRole("heading", { name: /Review/ }).waitFor();
    await button("Back to run").click();
    await button("Conversation").click();
    await workspace
      .getByText("Launch from T3", { exact: true })
      .first()
      .waitFor();
    await button("Hide factory").click();
    await button("Show factory").click();
    await button("YAML").click();
    await workspace.getByRole("dialog").waitFor();
    assert.equal(git(repo, "status", "--short"), "");
    console.log(
      "Factory launches, live stages, retry history, routing, Studio, drafts, PStack, defaults, background runs and approval recovery passed.",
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
