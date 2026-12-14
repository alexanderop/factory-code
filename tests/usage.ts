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

const home = mkdtempSync(join(tmpdir(), "factory-code-usage-"));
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
cat >> "$FACTORY_CODE_HOME/requests"
i=0
while [ ! -f "$FACTORY_CODE_HOME/go" ] && [ "$i" -lt 400 ]; do
  i=$((i+1))
  sleep .05
done
echo '{"type":"item.completed","item":{"type":"agent_message","text":"First reply."}}'
for n in 1 2; do
  echo '{"type":"turn.completed","model":"tiny","usage":{"input_tokens":100000,"cached_input_tokens":70000,"cache_write_input_tokens":5000,"output_tokens":20000,"reasoning_output_tokens":4000}}'
done
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
cat >> "$FACTORY_CODE_HOME/requests"
echo '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning","utilization":0.83,"rateLimitType":"five_hour"}}'
echo '{"type":"result","result":"Second reply.","usage":{"input_tokens":500,"output_tokens":200},"modelUsage":{"vision":{"inputTokens":500,"outputTokens":200,"cacheReadInputTokens":300,"costUSD":0.2}}}'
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

  async function send() {
    await click("Send request");
  }

  const dialog = page.getByRole("dialog", { name: "Usage" });

  const read = async (name: string) =>
    dialog.getByText(name, { exact: true }).first().waitFor();

  const slash = async () => {
    await message.fill("/usage-limits");
    await click("Show usage limits");
    await dialog.waitFor();
    assert.equal((await message.innerText()).trim(), "");
  };

  await message.fill("Calculate a cost");
  await send();
  await button("Stop").waitFor();
  await slash();
  await read(
    "No subscription limit reported. Token counts alone can’t determine the remaining allowance.",
  );
  await page.keyboard.press("Escape");
  writeFileSync(join(home, "go"), "");
  await see("First reply.");
  const replies = page.getByRole("main").getByRole("article");
  await replies
    .filter({ hasText: "First reply." })
    .getByText("Codex", { exact: true })
    .waitFor();
  await button("Usage for turn 1").focus();
  await page.keyboard.press("Enter");
  await read("120,000");
  await read("70.0%");
  await read("25,000");
  await read("Unpriced");
  await click("Prices for Codex · tiny");
  await click("Save prices");
  await read(
    "Enter all four prices as non-negative numbers. Use 0 for a free category.",
  );

  for (const [name, value] of [
    ["Fresh input", "2"],
    ["Cache reads", "1"],
    ["Cache writes", "4"],
    ["Output", "8"],
  ])
    await field(name).fill(value);
  await click("Save prices");
  await click("Cost");
  await read("$0.30");
  await page.keyboard.press("Escape");
  await chooseProvider(page, "claude-code");
  await message.fill("Review the estimate");
  await send();
  await see("Second reply.");
  await replies
    .filter({ hasText: "Second reply." })
    .getByText("Claude Code", { exact: true })
    .waitFor();
  await slash();
  await read("83.0% used");
  await read("Near limit");
  await page.keyboard.press("Escape");
  await page.reload();
  await button("Usage for turn 2").waitFor();
  await page.keyboard.press("Control+u");
  await read("121,000");
  await read("$0.50");
  await dialog.locator(":focus").waitFor();
  await page.keyboard.press("Control+Shift+1");
  await page.getByRole("button", { name: "24h", pressed: true }).waitFor();
  await page.keyboard.press("c");
  await page.getByRole("button", { name: "Cost", pressed: true }).waitFor();
  await page.keyboard.press("l");
  await read("83.0% used");
  await page.keyboard.press("t");
  await read("121,000");

  if (process.env.USAGE_SCREENSHOT)
    await page.screenshot({ path: process.env.USAGE_SCREENSHOT });
  const provider = dialog.getByRole("combobox", { name: "Usage provider" });
  await provider.selectOption({ label: "Codex" });
  await read("120,000");
  await read("$0.30");
  const breakdown = dialog.getByRole("table", { name: "Breakdown" });
  assert.equal(await breakdown.getByText("Claude Code · vision").count(), 0);
  await click("Hour");
  await breakdown.getByRole("columnheader", { name: "Hour" }).waitFor();
  await click("7d");
  await breakdown.getByRole("columnheader", { name: "Day" }).waitFor();
  await click("Model");
  await provider.selectOption({ label: "All providers" });
  await read("121,000");
  const model = page.getByRole("combobox", { name: "Usage model" });
  await model.selectOption({ label: "Claude Code · vision" });
  await read("1,000");
  await read("$0.20");
  await model.selectOption({ label: "All models" });
  await click("Model prices");
  await click("Set price for Claude Code · vision");
  await page
    .getByRole("combobox", { name: "Map to" })
    .selectOption({ label: "Codex · tiny" });
  await click("Save mapping");
  await click("Cost");
  await read("$0.3029");
  await page.keyboard.press("Escape");
  await click("Usage");
  await read("$0.3029");
  await page.setViewportSize({ width: 390, height: 810 });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.ok(
    await dialog
      .locator(".dialog-body")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.keyboard.press("Escape");

  assert.doesNotMatch(
    readFileSync(join(home, "requests"), "utf8"),
    /usage-limits/,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Usage, limits, model pricing, mapping, shortcuts and reload passed.",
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
