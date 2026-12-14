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

const home = mkdtempSync(join(tmpdir(), "factory-code-models-"));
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

for (const cli of ["codex", "claude"]) {
  writeFileSync(
    join(home, cli),
    `#!/bin/sh
set -eu
out="$FACTORY_CODE_HOME/${cli}"
if [ "$1" = "-c" ] && [ "$3" = "login" ]; then
  test "$4" = "--with-api-key" && test "$(cat)" = fixture-test-key && exit 0
  exit 1
fi
if [ "$1" = "debug" ]; then
 printf '%s\\n' "$@" > "$out-query"
 echo '{"models":[{"slug":"fast-a","display_name":"Fast built-in","visibility":"list","supported_reasoning_levels":[{"effort":"low"},{"effort":"high"}],"default_reasoning_level":"low","context_window":32768,"base_instructions":"PRIVATE"},{"slug":"deep","display_name":"Deep","visibility":"list","supported_reasoning_levels":[{"effort":"ultra"}]},{"slug":"hidden","visibility":"hide","supported_reasoning_levels":[]}]}'
 exit 0
fi
if [ "$1" = "--help" ]; then
 echo '--model <model> Use an alias e.g. "sonnet" or "opus"'
 echo '--effort <level> (low, medium, high)'
 exit 0
fi
cat > "$out-input"
printf '%s\\n' "$@" > "$out-args"
pwd > "$out-dir"
echo ${cli} > implementation.txt
touch "$out-ready"
for i in $(seq 1 200); do
 if [ -e "$FACTORY_CODE_HOME/claude-ready" ] && [ -e "$FACTORY_CODE_HOME/codex-ready" ]; then break; fi
 sleep 0.05
done
test -e "$FACTORY_CODE_HOME/claude-ready" && test -e "$FACTORY_CODE_HOME/codex-ready" || exit 1
${
  cli === "codex"
    ? `echo '{"type":"item.completed","item":{"type":"agent_message","text":"Codex finished"}}'
echo '{"type":"turn.completed"}'`
    : `echo '{"type":"result","result":"Claude finished"}'`
}
`,
    { mode: 0o755 },
  );
}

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

  await click("Settings");
  await click("Providers");
  await click("Accounts and tools");
  await field("Codex account name").fill("Development");
  await click("Add Codex account");
  await click("Use Development");
  await see("Development · Active");
  await page.getByText("Secrets · 0").click();
  await field("Secret name").fill("OPENAI_API_KEY");
  await page.getByLabel("Secret value").fill("fixture-test-key");
  await click("Save secret");
  await see("Secrets · 1");
  await click("Sign in");
  await see("Signed in");
  await page.getByText("MCP servers · 0").click();
  await field("MCP server name").fill("local_docs");
  await field("Executable").fill("demo-docs");
  await click("Save MCP server");
  await see("MCP servers · 1");
  await click("Disable local_docs");
  await click("Enable local_docs");
  await button("Disable local_docs").waitFor();
  await page.keyboard.press("Escape");
  await click("Settings");
  await click("Providers");
  await click("Models");

  const save = async (model: string, name: string) => {
    await field("Model ID").fill(model);
    await field("Display name").fill(name);
    await click("Save model");
    await see(name);
  };

  await save("fast-a", "Fast");
  await click("Edit Codex · fast-a");
  await field("Display name").fill("Fast local");
  await click("Update model");
  await see("Fast local");
  await combo("Model provider").selectOption("claude-code");
  await save("review-b", "Reviewer");
  await combo("Project model").selectOption("claude-code/review-b");
  await page
    .getByRole("combobox", { name: "Project model", disabled: false })
    .waitFor();
  await combo("Project reasoning effort").selectOption("medium");
  await page
    .getByRole("combobox", {
      name: "Project reasoning effort",
      disabled: false,
    })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await button("New thread").first().click();
  await button("plain").last().click();
  assert.equal(await combo("Provider").inputValue(), "claude-code");
  assert.equal(await field("Default model").inputValue(), "review-b");
  assert.equal(await combo("Reasoning effort").inputValue(), "medium");
  await page.setViewportSize({ width: 390, height: 780 });
  const controls = page.getByLabel("Model controls", { exact: true });
  await controls.click();
  assert.equal(await combo("Provider").inputValue(), "claude-code");
  assert.equal(await field("Default model").inputValue(), "review-b");
  await combo("Reasoning effort").selectOption("high");
  await controls.click();
  await combo("Provider").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1360, height: 875 });
  assert.equal(await combo("Reasoning effort").inputValue(), "high");
  await combo("Reasoning effort").selectOption("medium");
  await page.keyboard.press("Control+Alt+Period");
  assert.equal(await combo("Reasoning effort").inputValue(), "high");
  await page.keyboard.press("Control+Alt+Comma");
  assert.equal(await combo("Reasoning effort").inputValue(), "medium");
  await page.keyboard.press("Control+Alt+Shift+e");
  await page.getByRole("dialog", { name: "Pick reasoning" }).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await combo("Reasoning effort").inputValue(), "high");
  await page.keyboard.press("Control+Alt+Shift+e");
  await page.getByRole("dialog", { name: "Pick reasoning" }).waitFor();
  await page.keyboard.press("Control+3");
  assert.equal(await combo("Reasoning effort").inputValue(), "medium");
  await message.fill("Compare @Fast");
  await page.getByRole("option", { name: /Fast local/ }).click();
  await button("@fast-a:codex").waitFor();
  await message.fill("Compare this implementation");
  await page.keyboard.press("Control+Shift+m");
  const search = field("Search models");
  await search.waitFor();
  await search.press("Control+Shift+ArrowDown");
  await page
    .getByRole("button", { name: "Codex", pressed: true, exact: true })
    .waitFor();
  assert.equal(await button("Claude Code · review-b").count(), 0);
  await search.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  assert.ok(await search.evaluate((el) => document.activeElement === el));
  await search.fill("review-b");
  await search.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  assert.ok(
    await combo("Reasoning for Claude Code · review-b").evaluate(
      (el) => document.activeElement === el,
    ),
  );
  await search.focus();
  await page.keyboard.press("Control+1");
  await search.waitFor({ state: "hidden" });

  const automatic = page.waitForResponse((r) =>
    r.url().endsWith("/api/model-catalog"),
  );

  await click("Choose models");
  assert.doesNotMatch(await (await automatic).text(), /PRIVATE|hidden/);
  await page.getByText(/found · Codex CLI refresh/).waitFor();

  const catalog = page.waitForResponse((r) =>
    r.url().endsWith("/api/model-catalog"),
  );

  await click("Load CLI models");
  await page.getByText(/found · Bundled Codex catalog/).waitFor();
  assert.doesNotMatch(await (await catalog).text(), /PRIVATE|hidden/);
  await button("Codex · deep").waitFor();
  await button("Claude Code · sonnet").waitFor();
  assert.equal(
    readFileSync(join(home, "codex-query"), "utf8").trim(),
    "debug\nmodels\n--bundled",
  );
  assert.equal(await button("Codex · fast-a").count(), 1);
  await see("Fast local");
  await click("Refresh Codex catalog");
  await page.getByText(/found · Codex CLI refresh/).waitFor();
  assert.equal(
    readFileSync(join(home, "codex-query"), "utf8").trim(),
    "debug\nmodels",
  );
  await button("Codex · fast-a").click({ modifiers: ["Shift"] });
  await button("Use 2 models").waitFor();

  if (process.env.MODELS_SCREENSHOT)
    await page.screenshot({ path: process.env.MODELS_SCREENSHOT });
  await click("Use 2 models");
  await click("Remove Codex · fast-a");
  assert.equal(await field("Default model").inputValue(), "review-b");
  await click("Choose models");
  await click("Add Codex · fast-a to comparison");
  const codexEffort = combo("Reasoning for Codex · fast-a");
  assert.deepEqual(await codexEffort.locator("option").allTextContents(), [
    "CLI default",
    "Low",
    "High",
  ]);
  await codexEffort.selectOption("high");
  assert.equal(
    await combo("Reasoning for Claude Code · review-b").inputValue(),
    "medium",
  );
  await page.setViewportSize({ width: 390, height: 780 });
  const dialog = page.getByRole("dialog");
  assert.ok(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );

  if (process.env.MODELS_SCREENSHOT)
    await page.screenshot({ path: "/tmp/fc-eff-phone.png" });
  await page.setViewportSize({ width: 1360, height: 875 });
  await click("Use 2 models");
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("compare both"),
  });
  await button("Remove notes.txt").waitFor();
  await page.reload();
  await button("Remove notes.txt").waitFor();
  await button("Remove Claude Code · review-b · Medium").waitFor();
  await button("Remove Codex · fast-a · High").waitFor();
  await click("Send request");
  await see("2 independent runs");
  await page
    .getByRole("dialog")
    .getByText("Codex · fast-a · High", { exact: true })
    .waitFor();
  await click("Start 2 runs");
  await see("Claude finished");
  const nav = page.getByRole("navigation", { name: "Model runs" });
  await nav.getByRole("button", { name: /Codex · fast-a/ }).click();
  await see("Codex finished");
  assert.equal(await field("Default model").inputValue(), "fast-a");
  const read = (name: string) => readFileSync(join(home, name), "utf8").trim();

  assert.match(read("codex-args"), /-c\nmodel_reasoning_effort="high"/);
  assert.match(read("codex-args"), /mcp_servers.local_docs.command/);
  assert.doesNotMatch(read("codex-args"), /fixture-test-key/);
  assert.doesNotMatch(read("claude-args"), /local_docs/);
  assert.match(read("claude-args"), /--effort\nmedium/);
  assert.equal(await combo("Reasoning effort").inputValue(), "high");

  const a = read("codex-dir"),
    b = read("claude-dir");

  assert.notEqual(a, b);
  assert.notEqual(
    git(a, "branch", "--show-current"),
    git(b, "branch", "--show-current"),
  );
  assert.equal(git(a, "rev-parse", "HEAD"), git(b, "rev-parse", "HEAD"));

  for (const [cli, model] of [
    ["codex", "fast-a"],
    ["claude", "review-b"],
  ]) {
    const prompt = read(cli + "-input");
    assert(prompt.includes("Compare this implementation"));
    assert(prompt.includes("notes.txt"));
    assert(read(cli + "-args").includes("--model\n" + model));
    assert.equal(
      readFileSync(
        join(read(cli + "-dir"), "implementation.txt"),
        "utf8",
      ).trim(),
      cli,
    );
  }

  await page.reload();
  await nav.getByRole("button", { name: /Claude Code · review-b/ }).click();
  await see("Claude finished");
  await click("Choose models");
  assert.equal(await button("Add Codex · fast-a to comparison").count(), 0);
  await click("Codex · fast-a");
  assert.equal(await field("Default model").inputValue(), "fast-a");
  assert.equal(await combo("Reasoning effort").inputValue(), "");
  await message.fill("Switch to Codex for review");
  await combo("Reasoning effort").selectOption("high");
  await page.reload();
  await button("Send request").waitFor();
  assert.equal(await combo("Reasoning effort").inputValue(), "high");
  assert.equal(await field("Default model").inputValue(), "fast-a");
  await combo("Reasoning effort").selectOption("");
  await click("Send request");
  await click("Start run");
  await see("Codex finished");
  assert.doesNotMatch(read("codex-args"), /model_reasoning_effort/);
  await nav.getByRole("button", { name: /Claude Code · review-b/ }).waitFor();
  await click("New thread");
  assert.equal(await field("Default model").inputValue(), "review-b");
  await click("Settings");
  await click("Providers");
  await click("Models");
  await click("Remove Codex · fast-a");
  await button("Edit Codex · fast-a").waitFor({ state: "hidden" });
  await combo("Project model").selectOption("");
  await page
    .getByRole("combobox", { name: "Project model", disabled: false })
    .waitFor();
  assert.equal(await combo("Project model").inputValue(), "");
  await page.keyboard.press("Escape");
  await message.fill("Background request");
  await message.press("ControlOrMeta+Enter");
  await see("New thread in plain");
  await click("Start run");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await see("What should we work on?");
  assert.equal((await message.innerText()).trim(), "");
  await page.keyboard.type("Second draft");
  assert.equal((await message.innerText()).trim(), "Second draft");

  const thread = page.getByRole("complementary").getByRole("button", {
    name: /Background request.*Done|Done.*Background request/,
  });

  await thread.click();
  await see("Claude finished");
  await message.fill("Next please");
  await message.press("ControlOrMeta+Enter");
  await see("After sending");
  await page
    .getByRole("dialog")
    .getByText("Compare this implementation", { exact: true })
    .waitFor();
  await click("Start run");
  await nav.waitFor();
  await click("New thread");
  assert.equal((await message.innerText()).trim(), "Second draft");
  await thread.click();
  await see("Next please");
  assert.deepEqual(errors, []);
  console.log(
    "CLI discovery, reasoning shortcuts, project defaults, comparison drafts, model mentions, per-worktree CLI arguments and follow-up recovery passed",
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
