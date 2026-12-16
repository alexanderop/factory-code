import { chooseProvider, customModel } from "./modelControls.ts";
import { runFixture } from "./fixtureWorkspace.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  readFileSync,
  existsSync,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { git } from "../server/adapters/workspace.ts";
import assert from "node:assert/strict";

const home = mkdtempSync(join(tmpdir(), "factory-code-browser-"));
const repo = join(home, "plain-project");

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

// Exercise the real child process boundary without sending data to an agent service.
for (const cli of ["codex", "claude"])
  writeFileSync(
    join(home, cli),
    `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
if [ "$1" = "app-server" ]; then exit 0; fi
data=$(cat)
printf '%s\\n' "$@" > "${home}/${cli}-args"
printf '%s' "$data" > "${home}/${cli}-input"
if printf '%s' "$data" | grep -q "You are running inside Factory Code"; then exit 6; fi
if printf '%s' "$@" | grep -q "You are designing the"; then
 "${process.execPath}" "${join(import.meta.dirname, "tool-client.ts")}" --design-test "$@" || exit 4
 printf '%s\\n' '{"type":"result","result":"Proposed factory"}'
 exit 0
fi
if printf '%s' "$data" | grep -q "Evaluate the outgoing conditions for plan"; then
 printf '%s' "$data" | grep -q "Approved" || exit 5
 printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"[2]"}}'
 exit 0
fi
if printf '%s' "$data" | grep -q "create widget" && ! test -f proof.md; then
 "${process.execPath}" "${join(import.meta.dirname, "tool-client.ts")}" "$@" || exit 3
fi
echo "Saved by ${cli}" > proof.md
if [ "${cli}" = "codex" ]; then
 printf '%s' "$data" | grep -q "first request" || exit 2
 printf '%s\\n' '{"type":"item.started","item":{"type":"command_execution"}}'
 printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Recorded by codex\\nhistory present"}}'
 printf '%s\\n' '{"type":"turn.completed"}'
else
 printf '%s\\n' '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read"}]}}'
 printf '%s\\n' '{"type":"result","result":"Recorded by claude"}'
fi
exit 0
`,
    { mode: 0o755 },
  );

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_HOME: home,
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
  });

  await traceJourney(page);

  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = async (name: string) => button(name).click();

  const see = async (text: string) =>
    page.getByText(text, { exact: true }).first().waitFor();

  await page.goto(url);
  await button("Approve & continue").waitFor();
  await page.keyboard.press("Control+k");

  const search = page.getByRole("textbox", {
    name: "Search commands and threads",
  });

  await search.fill("keyboard");
  await search.press("Enter");
  const keySearch = page.getByRole("textbox", { name: "Search shortcuts" });
  await keySearch.and(page.locator(":focus")).waitFor();
  await keySearch.fill("diff");
  await button("Change Toggle changes").waitFor();
  assert.equal(await button("Change Toggle sidebar").count(), 0);
  await keySearch.fill("Ctrl+D");
  await button("Change Toggle changes").waitFor();
  await see("Split horizontally");
  await keySearch.fill("nonexistent command xyz");
  await see("No matching shortcuts.");
  await keySearch.press("Escape");
  assert.equal(await keySearch.inputValue(), "");
  await keySearch.fill("sidebar");
  await button("Change Toggle sidebar").click();
  await page.keyboard.press("Control+d");
  await page
    .getByText(/Already assigned/)
    .first()
    .waitFor();
  await page.keyboard.press("Control+Shift+y");
  await button("Change Toggle sidebar").getByText(/Y$/).waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await button("Hide sidebar").waitFor();
  await page.keyboard.press("Control+Shift+y");
  await button("Show sidebar").waitFor();
  await page.keyboard.press("Control+Shift+y");
  await button("Hide sidebar").waitFor();
  assert.match(
    (await button("Hide sidebar").getAttribute("title")) ?? "",
    /Y$/,
  );
  await page.keyboard.press("Control+/");
  await keySearch.and(page.locator(":focus")).waitFor();
  assert.equal(await keySearch.inputValue(), "");
  await keySearch.fill("browse files");
  await click("Change Browse files");
  await page.keyboard.press("Control+b");
  await button("Change Browse files").getByText(/B$/).waitFor();
  await page.keyboard.press("Control+f");
  await keySearch.and(page.locator(":focus")).waitFor();
  await keySearch.fill("custom");

  const resetSidebar = page.getByRole("button", {
    name: /^Reset Toggle sidebar to /,
  });

  await page.getByText(/is assigned to Browse files/).waitFor();
  assert.ok(await resetSidebar.isDisabled());
  await click("Change Browse files");
  await page.keyboard.press("Control+Shift+i");
  await button("Change Browse files").getByText(/I$/).waitFor();

  if (process.env.FACTORY_SHOTS) {
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "shortcut-settings.png"),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "shortcut-settings-mobile.png"),
    });
    await page.setViewportSize({ width: 1366, height: 850 });
  }

  await resetSidebar.click();
  await button("Change Toggle sidebar").waitFor({ state: "hidden" });
  await button("Change Browse files").getByText(/I$/).waitFor();
  await click("Clear shortcut search");
  await button("Change Toggle sidebar").getByText(/B$/).waitFor();
  await click("Reset shortcuts");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Shift+j");
  await page
    .getByRole("textbox", { name: "Preview title" })
    .fill("Manual widget");
  await page
    .getByRole("textbox", { name: "HTML source" })
    .fill(
      '<button onclick="this.textContent=7">Press</button><script>try{parent.document.title="unsafe"}catch{document.body.dataset.isolated="yes"}</script>',
    );
  await click("Add to thread");
  const manual = page.frameLocator('iframe[title="Manual widget"]');
  await manual.getByRole("button", { name: "Press" }).click();
  await manual.getByText("7", { exact: true }).waitFor();
  assert.equal(
    await manual.locator("body").getAttribute("data-isolated"),
    "yes",
  );
  await page.locator('iframe[title="Manual widget"][height="80"]').waitFor();
  await manual
    .locator('html[data-appearance="dark"]')
    .waitFor({ state: "attached" });
  await click("Settings");
  await click("Appearance");
  await click("Harbor light");
  await page.keyboard.press("Escape");
  await manual
    .locator('html[data-appearance="light"]')
    .waitFor({ state: "attached" });
  await manual.getByText("7", { exact: true }).waitFor();
  await page.keyboard.press("Control+Alt+Shift+a");
  await manual
    .locator('html[data-appearance="dark"]')
    .waitFor({ state: "attached" });
  await click("Expand preview");
  await manual.getByRole("button").click();
  await page.keyboard.press("Escape");
  await button("Expand preview").waitFor();
  await click("Source");
  await page.getByText(/parent.document.title/).waitFor();
  await click("Preview");
  await manual.getByText("7", { exact: true }).waitFor();
  await see("Run the verification suite?");
  await click("Open Factory Studio");
  const prompt = page.getByRole("textbox", { name: "Stage prompt" });
  const manifest = join(home, "todo-app/factory/factory.yaml");
  const original = readFileSync(manifest, "utf8");
  const question = "Ready to test?";
  await prompt.fill("Review the patch and the regression test.");
  await page
    .getByRole("combobox", { name: "Assigned worker" })
    .selectOption("investigator");
  const gate = page.getByRole("switch", { name: "Require human approval" });
  await gate.click();
  await gate.click();
  await page.getByRole("textbox", { name: "Approval question" }).fill(question);
  await click("Insert between Review and Verify");
  await page.getByRole("textbox", { name: "Stage name" }).fill("Check docs");
  await click("Insert stage");
  await button("Edit Check docs").waitFor();
  await click("Add condition");
  await page.getByRole("textbox", { name: "Condition 1" }).fill("Code changed");
  await page
    .getByRole("combobox", { name: "Destination 2" })
    .selectOption("review");
  await click("YAML");
  const edited = page.getByRole("textbox", { name: "Factory YAML" });
  await edited.press("ControlOrMeta+End");
  await edited.getByText(/Code changed/).waitFor();
  assert.match(await edited.innerText(), /stage: ["']?review/);
  await click("Stages");
  await click("Remove route 2");
  await click("Make unconditional");
  await click("Remove stage");
  await button("Edit Check docs").waitFor({ state: "hidden" });
  await click("Start");
  await page
    .getByRole("combobox", { name: "Default harness" })
    .selectOption("claude-code");
  await click("YAML");
  const source = page.getByRole("textbox", { name: "Factory YAML" });
  await source.press("ControlOrMeta+End");
  await source.getByText(/Ready to test/).waitFor();
  await source.press("ControlOrMeta+Home");
  assert.match(await source.innerText(), /claude-code/);
  const version = source.getByText("schemaVersion", { exact: true });

  const route = source
    .locator(".yaml-reference")
    .filter({ hasText: /^verify$/ });

  assert.notEqual(
    await version.evaluate((el) => getComputedStyle(el).color),
    await source
      .getByText("0.2.0", { exact: false })
      .first()
      .evaluate((el) => getComputedStyle(el).color),
  );
  await version.hover();
  const help = page.getByRole("tooltip");
  await help.getByText("Required").waitFor();
  assert.match(await help.innerText(), /Open Factory Spec version/);
  await version.click();
  await page.keyboard.press("Escape");
  await help.waitFor({ state: "hidden" });
  await source.getByText("investigator", { exact: true }).first().dblclick();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Control+Space");

  const option = (name: string) =>
    page.getByRole("option").filter({ hasText: name });

  await option("reviewer").waitFor();
  await option("investigator").click();
  await route.click();
  await page.keyboard.press("F1");
  await help.getByText(/Go to line/).waitFor();

  const targetLine = (await help.getByRole("button").innerText()).match(
    /\d+/,
  )?.[0];

  await page.keyboard.press("Escape");
  await page.keyboard.press("F12");
  await page
    .getByText("Ln " + targetLine + ", Col 5", { exact: true })
    .waitFor();
  await route.dblclick();
  await page.keyboard.insertText("nonexistent");
  await click("Review changes");
  await page.getByText(/Unknown stage: nonexistent/).waitFor();
  await source.getByText("nonexistent", { exact: true }).dblclick();
  await page.keyboard.type("ver");
  await option("verify").waitFor();
  await page.keyboard.press("Tab");
  await route.waitFor();
  await click("Review changes");
  await button("Save factory").waitFor();
  await click("Collapse factory.yaml");
  await click("Expand factory.yaml");
  assert.equal(readFileSync(manifest, "utf8"), original);
  await click("Save factory");
  await page.getByText(/Factory saved/).waitFor();
  assert.match(readFileSync(manifest, "utf8"), /Ready to test/);
  await click("Activity");
  await see("Run the verification suite?");
  await click("Filter threads");
  await page.getByRole("dialog").getByRole("button", { name: "Inbox" }).click();
  await click("Clear filters");
  await click("Inspect Fix");
  await see("Stage prompt");
  await click("Close");
  await click("Workers");
  await see("Review the patch without editing files.");
  await page.keyboard.press("Escape");
  await click("Toggle thread details");
  await page.getByRole("button", { name: /^Changes/ }).click();
  await see("src/todos.test.mjs");
  await click("Collapse src/todos.mjs");
  await button("Expand src/todos.mjs").waitFor();
  assert.equal(
    await button("Collapse src/todos.test.mjs").getAttribute("aria-expanded"),
    "true",
  );
  await click("Expand src/todos.mjs");
  await click("Toggle thread details");
  await click("Blueprint");
  await click("View YAML");
  await page.getByText(/schemaVersion:/).waitFor();
  await click("Close");
  await click("Activity");
  await page
    .getByRole("textbox", { name: "Approval note" })
    .fill("Ship the tests");
  await click("Approve & continue");
  await see("Run completed");
  await page.reload();
  await see("All 3 tests passed.");
  await see("Approved · Ship the tests");
  await click("Run history");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Fix duplicate todos/ })
    .click();
  await click("Thread actions");
  const threadName = page.getByRole("textbox", { name: "Thread title" });
  await threadName.fill("Checked duplicates");
  await threadName.press("Enter");
  await click("Search");
  await page
    .getByRole("textbox", { name: "Search threads and messages" })
    .fill("Checked");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Checked duplicates/ })
    .click();
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true })
    .click({ modifiers: ["Shift"] });
  await runFixture(url);
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /Fix duplicate todos/ })
    .click();
  await see("Ready to test?");
  await click("Reject");
  await see("Rejected");
  await page
    .getByRole("button", { name: "Add project", exact: true })
    .first()
    .click();
  await page.getByRole("textbox", { name: "~/Projects/my-app" }).fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  await see("This repository opens in direct agent mode.");
  const message = page.getByRole("textbox", { name: "Message" });
  const brief = page.getByRole("textbox", { name: "Factory brief" });
  await message.fill("$set");
  await page.getByRole("option", { name: /\$setup-factory/ }).click();
  assert.equal(await brief.inputValue(), "");
  await click("Cancel");
  await message.fill("/setup-factory Run checks before review");
  await message.press("Enter");
  assert.equal(await brief.inputValue(), "Run checks before review");
  await click("Cancel");
  assert.equal(
    await message.innerText(),
    "/setup-factory Run checks before review",
  );
  await message.fill("");
  await click("Create project factory");
  await see("New factory");
  await click("Start");
  await page
    .getByRole("textbox", { name: "Factory name" })
    .fill("Manual factory");
  await click("Global factory");
  await see("Shared workflow");
  await click("YAML");
  await source.getByText("developer", { exact: true }).first().dblclick();
  await page.keyboard.press("Backspace");
  await page.getByRole("button", { name: /Suggestions/ }).click();
  await option("reviewer").waitFor();
  assert.equal(await option("investigator").count(), 0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await source.getByText("developer", { exact: true }).nth(1).waitFor();
  await click("Project factory");
  await see("Manual factory");
  await click("Review changes");
  await button("Save factory").waitFor();
  assert(!existsSync(join(repo, "factory")));
  await click("Reset");
  await click("Activity");
  await message.fill("first request create widget");
  await click("Send request");
  await see("Recorded by codex");
  await see("Running a command");
  await button("Join Widget tasks").waitFor();
  await button("Approve isolated task").waitFor();
  await click("Review project");
  assert.equal(
    await page
      .getByRole("textbox", { name: "Project folder name" })
      .inputValue(),
    "agent-project",
  );
  assert(!existsSync(join(home, "projects", "agent-project")));
  await page.keyboard.press("Escape");
  const widget = page.frameLocator('iframe[title="Codex widget"]');
  await widget.getByRole("button", { name: "Compute" }).click();
  await widget.getByText("42").waitFor();
  await page.reload();
  await widget.getByRole("button", { name: "Compute" }).waitFor();
  await page.keyboard.press("Control+Shift+j");
  await button("Collapse preview").waitFor();
  await page.keyboard.press("Escape");
  await button("Expand preview").waitFor();
  await message.fill("second request");
  await message.press("Enter");
  await page.getByText("history present", { exact: true }).nth(1).waitFor();
  await click("Toggle thread details");
  await page.getByRole("button", { name: /^Changes/ }).click();
  await see("proof.md");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true })
    .click({ modifiers: ["Shift"] });
  await chooseProvider(page, "claude-code");
  await page.getByLabel("Attach files").setInputFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("Review context"),
  });
  await button("Remove notes.md").waitFor();
  await message.fill("another request create widget");
  await click("Send request");
  await see("Recorded by claude");

  const directory = /--add-dir\n([^\n]+)/.exec(
    readFileSync(join(home, "claude-args"), "utf8"),
  )?.[1];

  assert(directory && directory.startsWith(join(home, "uploads") + "/"));
  const file = join(directory, "file.md");
  assert(readFileSync(join(home, "claude-input"), "utf8").includes(file));
  assert.equal(readFileSync(file, "utf8"), "Review context");
  await page
    .frameLocator('iframe[title="Claude widget"]')
    .getByRole("button", { name: "Compute" })
    .waitFor();
  await page.keyboard.press("Control+d");
  await see("proof.md");
  await page.keyboard.press("Control+d");
  await see("Claude widget");
  await message.fill("Keep me");
  await page.reload();
  await see("Claude widget");
  assert.equal(await message.innerText(), "Keep me");
  await page.keyboard.press("Control+2");
  await see("Codex widget");
  await page.keyboard.press("Control+Shift+[");
  await see("Claude widget");
  assert.equal(await message.innerText(), "Keep me");
  await page.keyboard.press("Control+Shift+n");
  await see("This repository opens in direct agent mode.");
  await page.keyboard.type("Typing works");
  assert.equal(await message.innerText(), "Typing works");
  await message.fill("");
  await page.keyboard.press("Control+1");
  await see("Claude widget");
  await chooseProvider(page, "codex");
  await customModel(page, "test-model");
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open proof.md");
  await click("Mention in chat");
  await message.getByRole("button", { name: "@proof.md" }).waitFor();
  assert.equal(await message.innerText(), "Keep me @proof.md ");
  await page.keyboard.press("Control+d");
  await click("Comment on proof.md:1");
  await page
    .getByRole("textbox", { name: "Review comment" })
    .fill("Explain this change");
  await click("Add to message");
  assert.match(
    await message.innerText(),
    /Keep me @proof.md [\s\S]*Review proof.md:1[\s\S]*Explain this change/,
  );
  await message.fill("first request after handoff");
  await click("Send request");
  await see("Recorded by codex");
  await see("Switched to codex · test-model");
  assert.match(
    readFileSync(join(home, "codex-input"), "utf8"),
    /another request create widget/,
  );
  await click("Settings");
  await click("Global defaults");
  const rules = page.getByRole("textbox", { name: "Global CLAUDE.md" });
  await rules.fill("Use shared conventions.");
  await page.getByRole("switch", { name: "Apply global CLAUDE.md" }).click();
  await click("Create factory");
  await button("Edit in Studio").waitFor();
  assert.equal(await rules.inputValue(), "Use shared conventions.");
  writeFileSync(join(repo, "CLAUDE.md"), "Local rules win.");
  await click("Save defaults");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true })
    .click({ modifiers: ["Shift"] });
  await chooseProvider(page, "claude-code");
  await message.fill("apply rules");
  await click("Send request");
  await see("Recorded by claude");
  assert.match(
    readFileSync(join(home, "claude-input"), "utf8"),
    /Use shared conventions[\s\S]+Local rules win/,
  );
  await click("Settings");
  await click("Global defaults");
  await click("Edit in Studio");
  await see("Global Factory Studio");
  await prompt.fill("Make a short plan for the changes.");
  await click("Review changes");
  await click("Save factory");
  await page.getByText(/Factory saved/).waitFor();
  assert.match(
    readFileSync(join(home, "global/factory/factory.yaml"), "utf8"),
    /Make a short plan/,
  );
  await click("Global defaults");
  const mode = page.getByRole("combobox", { name: "Apply global factory to" });
  await mode.selectOption("all");
  await click("Save defaults");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true })
    .click({ modifiers: ["Shift"] });
  await see("New runs follow the Shared workflow global blueprint.");
  await message.fill("first request in global factory");
  await click("Send request");
  await see("Proceed with this plan?");
  assert.match(
    readFileSync(join(home, "codex-input"), "utf8"),
    /Use shared conventions[\s\S]+Local rules win[\s\S]+Make a short plan/,
  );
  await page.keyboard.press("Control+Shift+n");
  const request = "Set up a local factory that runs tests before review";
  await message.fill(request);
  await click("Send request");
  assert.equal(await brief.inputValue(), request);
  assert.equal(
    await page.getByRole("combobox", { name: "Factory target" }).inputValue(),
    "project",
  );
  await click("Start design");
  await see("Proposed factory");
  assert.equal(
    await page
      .getByRole("region", { name: "Drafts" })
      .getByText(request, { exact: true })
      .count(),
    0,
  );
  const localManifest = join(repo, "factory/factory.yaml");
  assert(!existsSync(localManifest));
  await click("Open proposal in Studio");
  await see("Designed project");
  await click("Review changes");
  await button("Save factory").waitFor();
  assert(!existsSync(localManifest));
  await click("Save factory");
  await page.getByText(/Factory saved/).waitFor();
  assert.match(readFileSync(localManifest, "utf8"), /Designed project/);
  assert(existsSync(join(repo, "factory/workers/developer/worker.md")));
  const globalManifest = join(home, "global/factory/factory.yaml");
  assert.match(readFileSync(globalManifest, "utf8"), /Shared workflow/);
  await click("Design with agent");
  await page
    .getByRole("combobox", { name: "Factory target" })
    .selectOption("global");
  await page
    .getByRole("combobox", { name: "Design agent" })
    .selectOption("claude-code");
  await brief.fill("Update the shared workflow");
  await click("Start design");
  await see("Global factory proposal");
  await click("Open proposal in Studio");
  await see("Designed global");
  await click("Review changes");
  await button("Save factory").waitFor();
  assert.match(readFileSync(globalManifest, "utf8"), /Shared workflow/);
  await click("Save factory");
  await page.getByText(/Factory saved/).waitFor();
  assert.match(readFileSync(globalManifest, "utf8"), /Designed global/);
  assert.match(readFileSync(localManifest, "utf8"), /Designed project/);
  await click("Activity");
  await page.keyboard.press("Control+3");
  await see("Proceed with this plan?");
  await page.setViewportSize({ width: 390, height: 810 });
  await button("Show sidebar").waitFor();
  await button("Approve & continue").click({ trial: true });
  await page.reload();
  await see("Global factory proposal");
  await page.keyboard.press("Control+Shift+e");
  await button("Edit Plan").waitFor();
  await button("Edit Plan").click();
  await page.getByRole("textbox", { name: "Stage prompt" }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.setViewportSize({ width: 1366, height: 850 });
  await click("Add condition");
  await page
    .getByRole("textbox", { name: "Condition 1" })
    .fill("Needs implementation");
  await page
    .getByRole("combobox", { name: "Destination 2" })
    .selectOption("review");
  await click("Review changes");
  await click("Save factory");
  await page.getByText(/Factory saved/).waitFor();
  await page.keyboard.press("Control+Shift+n");
  await message.fill("first request for routing");
  await click("Send request");
  await button("Approve & continue").waitFor();

  if (await button("Show sidebar").isVisible()) await click("Show sidebar");

  if (await button("Clear filters").isVisible()) await click("Clear filters");
  await page
    .locator('[data-sidebar-id][aria-current="true"]')
    .evaluate((node) => {
      const data = new DataTransfer();
      data.items.add(
        new File(["for the next turn"], "follow-up.txt", {
          type: "text/plain",
        }),
      );
      node.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: data,
        }),
      );
    });
  await button("Remove follow-up.txt").waitFor();
  await button("Queue follow-up").waitFor();
  await click("Remove follow-up.txt");
  await click("Decision note");
  await click("Approve & continue");
  await see("Run completed");
  await see("Route 2 · Otherwise");
  await page.getByText("Route 2 · Otherwise", { exact: true }).click();
  await page
    .getByRole("button", { name: /Otherwise.*Taken.*Review/ })
    .first()
    .waitFor();
  await page.reload();
  await see("Route 2 · Otherwise");
  assert.deepEqual(errors, []);
  assert.equal(
    (await fetch(url + "/api/action", { method: "POST", body: "{}" })).status,
    403,
  );
  console.log(
    "Browser journey passed with visual editing, both scoped design agents, HTML tools and persisted approvals.",
  );
} catch (error) {
  await captureFailure(browser);
  throw error;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
