import {
  chooseProvider,
  chooseEffort,
  customModel,
  selection,
} from "./modelControls.ts";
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

const home = mkdtempSync(join(tmpdir(), "factory-code-pstack-"));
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
  join(home, "claude"),
  `#!/bin/sh
set -eu
if [ "$1" = "--help" ]; then
  echo '--model <model> Use an alias e.g. "sonnet" or "opus"'
  echo '--effort <level> (low, medium, high)'
  exit 0
fi
input=$(cat)
printf '%s\\n' "$@" >> "$FACTORY_CODE_HOME/args"
case "$input" in
  *"Evaluate the outgoing conditions for intake"*) result='[1]' ;;
  *"stage investigation · worker investigator"*) result='Read-only investigation complete' ;;
  *"stage intake · worker intake"*) result='Investigation requested' ;;
  *) result='Direct reply' ;;
esac
printf '{"type":"result","result":"%s"}\\n' "$result"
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

  const combo = (name: string) =>
    page.getByRole("combobox", { name, exact: true });

  const workflow = combo("Workflow");

  const next = () =>
    page
      .getByRole("complementary")
      .getByRole("button", { name: "New thread", exact: true })
      .click();

  assert.equal(await workflow.inputValue(), "direct");
  await chooseProvider(page, "claude-code");
  await customModel(page, "opus");
  await chooseEffort(page, "high");
  await workflow.selectOption("pstack");
  await button("View factory workflow").waitFor();
  assert.equal((await selection(page)).provider, "Claude Code");
  assert.equal((await selection(page)).model, "opus");
  assert.equal((await selection(page)).effort.toLowerCase(), "high");
  const pin = button("Set as project default");

  for (const width of [390, 1360]) {
    await page.setViewportSize({ width, height: 875 });
    assert.ok(
      await pin.evaluate((node) => node.scrollWidth <= node.clientWidth),
      "Project default label fits at " + width,
    );
  }

  await pin.click();
  await button("Reset project default").waitFor();

  if (process.env.FACTORY_SHOTS) {
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "pstack.png"),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "pstack-mobile.png"),
    });
    await page.setViewportSize({ width: 1360, height: 875 });
  }

  await message.fill("Explain the architecture without editing.");
  await page.reload();
  await button("Reset project default").waitFor();
  assert.equal(await workflow.inputValue(), "pstack");
  assert.equal((await selection(page)).effort.toLowerCase(), "high");
  await click("Send request");
  await see("Read-only investigation complete");
  assert.match(readFileSync(join(home, "args"), "utf8"), /--effort\nhigh/);
  assert(!existsSync(join(repo, "factory")));
  await next();
  assert.equal(await workflow.inputValue(), "pstack");
  await workflow.selectOption("direct");
  await chooseProvider(page, "claude-code");
  await message.fill("Use just the agent this time");
  await click("Send request");
  await see("Direct reply");
  await next();
  assert.equal(await workflow.inputValue(), "pstack");
  await click("Reset project default");
  await button("Set as project default").waitFor();
  await next();
  assert.equal(await workflow.inputValue(), "direct");
  await click("Settings");
  await click("Global defaults");
  await combo("Apply global factory to").selectOption("pstack-fallback");
  await click("Save defaults");
  await next();
  assert.equal(await workflow.inputValue(), "pstack");
  await click("View factory workflow");

  if (process.env.FACTORY_SHOTS)
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "pstack-blueprint.png"),
    });
  await button("Customize for project").first().click();
  await click("Review changes");
  await button("Save factory").waitFor();
  assert(!existsSync(join(repo, "factory")));
  await click("Save factory");
  await page.getByText(/Factory saved/).waitFor();
  assert(existsSync(join(repo, "factory/stages/verify.md")));
  assert(existsSync(join(repo, "factory/workers/builder/worker.md")));
  await next();
  assert.equal(await workflow.inputValue(), "factory");
  assert.deepEqual(errors, []);
} catch (error) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-1400));
  throw error;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
