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
import { git } from "../server/workspace.ts";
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
data=$(cat)
printf '%s' "$data" > "${home}/${cli}-input"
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
const server = spawn(process.execPath, ["server/main.ts"], {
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
  await page.keyboard.press("Control+/");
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
  await click("YAML");
  const source = page.getByRole("textbox", { name: "Factory YAML" });
  assert.match(await source.inputValue(), /Ready to test/);
  const valid = await source.inputValue();
  await source.fill(valid.replace("to: verify", "to: nonexistent"));
  await click("Review changes");
  await page.getByText(/Unknown stage: nonexistent/).waitFor();
  await source.fill(valid);
  await click("Review changes");
  await button("Save factory").waitFor();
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
  await page.getByRole("button", { name: /^Changes/ }).click();
  await see("src/todos.test.mjs");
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
  await click("Thread options");
  await page
    .getByRole("textbox", { name: "Thread title" })
    .fill("Checked duplicates");
  await click("Save name");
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
    .click();
  await page.getByRole("button", { name: /Run the offline example/ }).click();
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
  await message.fill("first request create widget");
  await click("Send request");
  await click("Start run");
  await see("Recorded by codex");
  await see("Running a command");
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
  await click("Start run");
  await page.getByText("history present", { exact: true }).nth(1).waitFor();
  await page.getByRole("button", { name: /^Changes/ }).click();
  await see("proof.md");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "New thread", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Provider" })
    .selectOption("claude-code");
  await message.fill("another request create widget");
  await click("Send request");
  await click("Start run");
  await see("Recorded by claude");
  await page
    .frameLocator('iframe[title="Claude widget"]')
    .getByRole("button", { name: "Compute" })
    .waitFor();
  await page.keyboard.press("Control+d");
  await see("proof.md");
  await page.keyboard.press("Control+d");
  await see("Claude widget");
  await message.fill("Keep me");
  await page.keyboard.press("Control+2");
  await see("Codex widget");
  await page.keyboard.press("Control+Shift+[");
  await see("Claude widget");
  assert.equal(await message.inputValue(), "Keep me");
  await page.keyboard.press("Control+n");
  await see("This repository opens in direct agent mode.");
  await page.keyboard.type("Typing works");
  assert.equal(await message.inputValue(), "Typing works");
  await message.fill("");
  await page.keyboard.press("Control+1");
  await see("Claude widget");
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
    .click();
  await page
    .getByRole("combobox", { name: "Provider" })
    .selectOption("claude-code");
  await message.fill("apply rules");
  await click("Send request");
  await see("Global + Project");
  await click("Start run");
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
    .click();
  await see("New runs follow the Shared workflow global blueprint.");
  await message.fill("first request in global factory");
  await click("Send request");
  await see("Global · Shared workflow");
  await click("Start run");
  await see("Proceed with this plan?");
  assert.match(
    readFileSync(join(home, "codex-input"), "utf8"),
    /Use shared conventions[\s\S]+Local rules win[\s\S]+Make a short plan/,
  );
  await page.setViewportSize({ width: 390, height: 810 });
  await page.reload();
  await see("Proceed with this plan?");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  assert.deepEqual(errors, []);
  assert.equal(
    (await fetch(url + "/api/action", { method: "POST", body: "{}" })).status,
    403,
  );
  console.log(
    "Browser journey passed including both CLI fixtures and persisted approvals.",
  );
} finally {
  await browser.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  rmSync(home, { force: true, recursive: true });
}
