import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { readPrompt } from "./rich-composer.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-issues-"));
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
  join(home, "gh"),
  `#!/bin/sh
case "$*" in
  *issues/317/comments*) echo '[{"user":{"login":"Sam"},"body":"Mobile is affected too."}]';;
  *issues/317) echo '{"title":"Preserve cart","body":"Keep the cart on reload.","assignees":[{"login":"Alex"}],"state":"open","comments":1,"html_url":"https://github.com/acme/shop/issues/317"}';;
  *) echo '[]';;
esac
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
set -eu
cat > "$FACTORY_CODE_HOME/last-message"
"${process.execPath}" "${join(import.meta.dirname, "issue-client.ts")}" "$@"
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Read the issue"}}'
echo '{"type":"turn.completed"}'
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

  const jira = "https://store.atlassian.net/browse/PAY-482";

  const issue = (key: string) =>
    page.getByRole("link", { name: "Issue details · " + key, exact: true });

  const panel = page.getByRole("complementary", { name: "Issue details" });
  const sidebar = page.locator(".sidebar");
  await message.fill("Guard the Pay button\nFix " + jira + "?ref=test");
  await click("Send request");
  await issue("PAY-482").click();
  await panel.getByText("Prevent duplicate charges").waitFor();
  await panel.getByText("Disable Pay until checkout finishes.").waitFor();
  await click("Comments (1)");
  await panel.getByText("Try on mobile.").waitFor();
  await click("Description");
  await click("Pin issue panel");
  await see("Read the issue");
  await sidebar.getByText("PAY-482", { exact: true }).waitFor();
  await click("New thread");
  await message.fill(
    "Restore saved carts\nhttps://github.com/acme/shop/issues/317 and Linear WEB-93",
  );
  await click("Send request");
  await issue("acme/shop#317").waitFor();
  await click("Load from GitHub");
  await panel.getByText("Keep the cart on reload.").waitFor();
  await click("Comments (1)");
  await panel.getByText("Mobile is affected too.").waitFor();
  await panel.getByRole("button", { name: /WEB-93/ }).click();
  await issue("acme/shop#317").waitFor();
  await panel.getByText("Restore focus after closing the picker.").waitFor();
  await click("Make primary");
  await issue("WEB-93").waitFor();
  await sidebar.getByText("Guard the Pay button", { exact: true }).click();
  await panel.getByText("Prevent duplicate charges").waitFor();
  await page.setViewportSize({ width: 375, height: 720 });
  assert(await issue("PAY-482").isVisible());
  assert(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
  await click("Close issue details");
  await page.setViewportSize({ width: 1360, height: 875 });
  await issue("PAY-482").click();
  await click("Unlink");
  await issue("PAY-482").waitFor({ state: "hidden" });
  await message.fill("Recheck " + jira);
  await click("Send request");
  await page.getByText("Read the issue", { exact: true }).nth(1).waitFor();
  assert.equal(await issue("PAY-482").count(), 0);
  await click("Thread options");
  await click("Linked items");
  await field("Issue or pull request link").fill(jira);
  await click("Link issue");
  await click("View issue PAY-482");
  await panel.getByText(/Linked to this thread/).waitFor();
  await click("Draft refresh request");
  assert.match(await readPrompt(message), /PAY-482/);
  await page.reload();
  await sidebar.getByText("Restore saved carts", { exact: true }).click();
  await issue("WEB-93").click();
  await panel.getByRole("button", { name: /#317/ }).click();
  await panel.getByText("Keep the cart on reload.").waitFor();
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  await sidebar
    .getByRole("combobox", { name: "Search threads" })
    .fill("Preserve cart");
  await page
    .getByRole("option", { name: /Restore saved carts.*WEB-93/ })
    .waitFor();
  assert.deepEqual(errors, []);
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
