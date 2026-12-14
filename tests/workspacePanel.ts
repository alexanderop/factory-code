import { chromium } from "playwright";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-panel-"));

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: {
    ...process.env,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_HOME: home,
    GIT_AUTHOR_NAME: "Example",
    GIT_AUTHOR_EMAIL: "demo@example.org",
    GIT_COMMITTER_NAME: "Example",
    GIT_COMMITTER_EMAIL: "demo@example.org",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const ready = once(server.stdout, "data");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 940 } });

await traceJourney(page);

page.setDefaultTimeout(8500);

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

try {
  // Keep the OS launch isolated while exercising the renderer and its saved choice.
  await page.context().addInitScript(() => {
    Object.defineProperty(window, "factoryCodeDesktop", {
      value: {
        mac: true,
        editors: async () => ["VS Code", "Zed"],
        open: async (id: string, terminal: boolean, editor: string) => {
          sessionStorage.setItem(
            "opened",
            JSON.stringify({ id, terminal, editor }),
          );
        },
        onAlert: () => () => {},
        badge: async () => {},
        closeAlert: async () => {},
      },
    });
  });
  const [output] = await ready;
  await page.goto(output.toString().trim().split(" ").at(-1));
  await button("Approve & continue").click();
  await page.getByText("Run completed", { exact: true }).waitFor();
  const worktrees = join(home, "worktrees");
  const cwd = join(worktrees, readdirSync(worktrees)[0]);
  const original = git(cwd, "branch", "--show-current").trim();
  const panel = page.getByRole("region", { name: "Workspace tools" });
  await panel.getByTitle("Connected").waitFor();
  await panel.getByRole("button", { name: "Choose editor" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Open in Zed" })
    .click();
  await panel.getByRole("button", { name: "Open in Zed" }).waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("opened")),
    JSON.stringify({
      id: readdirSync(worktrees)[0],
      terminal: false,
      editor: "Zed",
    }),
  );
  await page.reload();
  await panel.getByRole("button", { name: "Open in Zed" }).waitFor();
  await panel.getByText("No running servers").waitFor();
  await panel.getByRole("button", { name: original, exact: true }).click();
  await page.getByText(/Commit or stash local changes/).waitFor();
  await page.keyboard.press("Escape");
  await button("Commit").click();
  const dialog = page.getByRole("dialog");
  await button("Stage src/todos.mjs").click();
  await button("Unstage src/todos.mjs").waitFor();
  await button("Stage src/todos.test.mjs").click();
  await button("Unstage src/todos.test.mjs").waitFor();
  await dialog
    .getByRole("textbox", { name: "Commit message" })
    .fill("Quick commit");
  await button("Commit staged changes").click();
  await dialog.getByText(/· Quick commit/).waitFor();
  assert.equal(git(cwd, "status", "--porcelain"), "");
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: original, exact: true }).click();

  const search = dialog.getByRole("textbox", {
    name: "Search or create a branch",
  });

  await search.fill("topic/fast");
  await button("Create and switch to topic/fast").click();
  await panel
    .getByRole("button", { name: "topic/fast", exact: true })
    .waitFor();
  assert.equal(git(cwd, "branch", "--show-current").trim(), "topic/fast");
  const bare = join(home, "origin.git");
  git(home, "init", "--bare", bare);
  git(cwd, "remote", "add", "origin", bare);
  await button("Commit").click();
  await button("Push branch").click();
  await button("Push to origin").click();
  await page.getByText(/^Pushed /).waitFor();
  assert.equal(
    git(bare, "rev-parse", "topic/fast"),
    git(cwd, "rev-parse", "HEAD"),
  );
  git(
    cwd,
    "remote",
    "set-url",
    "origin",
    "https://github.com/example/widgets.git",
  );
  await button("Commit").click();
  await button("Open pull request").click();
  await dialog.getByRole("textbox", { name: "Target branch" }).waitFor();
  await button("Cancel").click();
  await panel.getByRole("button", { name: "topic/fast", exact: true }).click();
  await search.fill(original);
  await dialog
    .getByRole("button", { name: new RegExp("^" + original) })
    .click();
  await panel.getByRole("button", { name: original, exact: true }).waitFor();
  assert.equal(git(cwd, "branch", "--show-current").trim(), original);
  console.log("Workspace panel branch, commit, push and PR controls passed.");
} catch (error) {
  await captureFailure(browser);
  console.error((await page.locator("body").innerText()).slice(-900));
  throw error;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
