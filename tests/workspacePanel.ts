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
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const right = page.getByRole("region", { name: "Right panel" });
  await tab("Factory").waitFor();
  assert(
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "T",
          code: "KeyT",
          ctrlKey: true,
          shiftKey: true,
          cancelable: true,
        }),
      ),
    ),
    "The browser keeps its shortcut when there is no closed tab",
  );
  await button("Close Factory tab").click();
  await right.getByRole("heading", { name: "Open a surface" }).waitFor();
  await button("Reopen Factory tab").click();
  await tab("Factory").press("Delete");
  await button("Add surface").and(page.locator(":focus")).waitFor();
  assert(
    await right
      .getByRole("button", { name: "Pull requests", exact: true })
      .isDisabled(),
  );
  await page.keyboard.press("f");
  await tab("Files").waitFor();
  await button("Add surface").click();
  await button("Diff").click();
  await right.getByRole("tabpanel", { name: "Diff" }).waitFor();
  await button("Add surface").click();
  await page.keyboard.press("w");
  await tab("Factory").waitFor();
  await tab("Diff").click();
  await tab("Diff").press("Shift+ArrowLeft");
  assert.deepEqual(await right.getByRole("tab").allTextContents(), [
    "Diff",
    "Files",
    "Factory",
  ]);
  await right.getByTitle("Needs approval").waitFor();
  await tab("Diff").press("End");
  await tab("Factory").and(page.locator(":focus")).waitFor();
  await tab("Factory").press("Home");
  await tab("Diff").and(page.locator(":focus")).waitFor();
  await tab("Files").click({ button: "middle" });
  await tab("Files").waitFor({ state: "hidden" });
  await right.getByRole("tabpanel", { name: "Diff" }).waitFor();
  await tab("Diff").press("Delete");
  await tab("Factory").and(page.locator(":focus")).waitFor();
  await button("Hide right panel").click();
  await right.waitFor({ state: "hidden" });
  await page.keyboard.press("Control+Shift+t");
  await right.getByRole("tabpanel", { name: "Diff" }).waitFor();
  await page.reload();
  await button("Add surface").click();
  await button("Reopen Files tab").click();
  await right.getByRole("tabpanel", { name: "Files" }).waitFor();
  assert.deepEqual(await right.getByRole("tab").allTextContents(), [
    "Diff",
    "Files",
    "Factory",
  ]);
  await button("Add surface").click();
  assert.equal(
    await right.getByRole("button", { name: /^Reopen / }).count(),
    0,
  );
  await button("Diff").click();
  await button("Maximize right panel").click();
  await button("Restore right panel").click();
  const edge = page.getByRole("separator", { name: "Resize right panel" });
  const before = Number(await edge.getAttribute("aria-valuenow"));
  await edge.press("ArrowLeft");
  await page.waitForFunction(
    (value) =>
      document
        .querySelector('[aria-label="Resize right panel"]')
        ?.getAttribute("aria-valuenow") === String(value),
    before + 32,
  );
  await button("Hide right panel").click();
  await right.waitFor({ state: "hidden" });
  await button("Toggle right panel").click();
  await right.getByRole("tabpanel", { name: "Diff" }).waitFor();
  await page.reload();
  await right.getByRole("tabpanel", { name: "Diff" }).waitFor();
  assert.equal(Number(await edge.getAttribute("aria-valuenow")), before + 32);
  assert.deepEqual(await right.getByRole("tab").allTextContents(), [
    "Diff",
    "Files",
    "Factory",
  ]);
  await button("Add surface").click();
  await button("Files").click();
  assert.equal(await right.getByRole("tab").count(), 3);
  const fileSearch = right.getByRole("textbox", { name: "Find file" });
  await fileSearch.fill("src");
  await fileSearch.press("d");
  await right.getByRole("tabpanel", { name: "Files" }).waitFor();
  await fileSearch.fill("src tds");
  const source = button("Open src/todos.mjs");
  const test = button("Open src/todos.test.mjs");
  await source.waitFor();
  await test.waitFor();
  await fileSearch.press("ArrowDown");
  await fileSearch.press("Enter");
  await right
    .getByRole("textbox", { name: "Edit src/todos.test.mjs" })
    .waitFor();
  assert.equal(await test.getAttribute("aria-current"), "true");
  assert.equal(await fileSearch.inputValue(), "src tds");
  await fileSearch.press("Escape");
  assert.equal(await fileSearch.inputValue(), "");
  await button("Browse src/").waitFor();
  await fileSearch.fill("./src/todos.mjs");
  await fileSearch.press("Enter");
  await right.getByRole("textbox", { name: "Edit src/todos.mjs" }).waitFor();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await button("Copy relative path").click();
  await button("Path copied").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "src/todos.mjs",
  );
  await button("Hide file list").click();
  await fileSearch.waitFor({ state: "hidden" });
  await button("Reveal src/todos.mjs in file list").click();
  await source.waitFor();
  await test.waitFor();
  assert.equal(await fileSearch.inputValue(), "");
  await fileSearch.press("Backspace");
  await button("Browse src/").waitFor();
  await fileSearch.fill("xyznotafile");
  await right.getByText("No matching files").waitFor();
  await button("Clear file search").click();
  await button("Browse src/").waitFor();
  assert.ok(await fileSearch.evaluate((el) => document.activeElement === el));
  await button("Add surface").click();
  await button("Linked items").click();

  const link = right.getByRole("textbox", {
    name: "Issue or pull request link",
  });

  await link.fill("acme/widgets#14");
  await tab("Files").click();
  await tab("Linked items").click();
  assert.equal(await link.inputValue(), "acme/widgets#14");
  await link.fill("https://store.atlassian.net/browse/PAY-482");
  await button("Link issue").click();
  await button("View issue PAY-482").click();
  await button("Close issue details").click();
  assert.equal(await link.inputValue(), "");
  await button("Close Linked items tab").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await right.waitFor({ state: "hidden" });
  await button("Toggle right panel").click();
  await tab("Factory").click();
  assert(await right.evaluate((node) => node.scrollWidth <= node.clientWidth));
  await button("Hide right panel").click();
  await page.setViewportSize({ width: 1480, height: 940 });
  await tab("Factory").waitFor();
  await button("Approve & continue").click();
  await page.getByText("Run completed", { exact: true }).waitFor();
  const worktrees = join(home, "worktrees");
  const cwd = join(worktrees, readdirSync(worktrees)[0]);
  const original = git(cwd, "branch", "--show-current").trim();
  const panel = page.getByRole("region", { name: "Workspace tools" });
  const details = () => button("Toggle thread details").click();
  await details();
  await panel.getByTitle("Connected").waitFor();
  await panel.getByRole("button", { name: "Choose editor" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Open in Zed" })
    .click();
  await details();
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
  await details();
  await panel.getByRole("button", { name: "Open in Zed" }).waitFor();
  await panel.getByText("No running servers").waitFor();
  git(cwd, "branch", "topic/fix-login");
  git(cwd, "branch", "another/topic/fix");
  git(cwd, "branch", "main-copy");
  await panel.getByRole("button", { name: original, exact: true }).click();
  await page.getByText(/Commit or stash local changes/).waitFor();
  const dialog = page.getByRole("dialog");

  const search = dialog.getByRole("textbox", {
    name: "Search or create a branch",
  });

  await search.and(page.locator(":focus")).waitFor();
  await search.fill("topic");
  assert(await button("Create and switch to topic").isDisabled());
  await search.press("ArrowDown");
  await search.press("Enter");
  await search.press("Escape");
  assert.equal(await search.inputValue(), "");
  await page.keyboard.press("Escape");
  await details();
  await button("Commit").click();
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
  await details();
  await panel.getByRole("button", { name: original, exact: true }).click();

  const selectedBranch = dialog
    .getByRole("button")
    .and(page.locator('[aria-current="true"]'));

  await button("Copy branch name").click();
  await button("Branch name copied").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    original,
  );
  await search.fill("main");
  assert(
    await dialog.getByRole("button", { name: /^main In use/ }).isDisabled(),
  );
  await search.press("Enter");
  assert.equal(await selectedBranch.count(), 0);
  await search.fill("MAIN");
  assert.equal(await selectedBranch.count(), 0);
  await search.fill("topic");
  await selectedBranch.getByText("topic/fix-login").waitFor();
  await search.press("ArrowDown");
  await selectedBranch.getByText("another/topic/fix").waitFor();
  await search.press("ArrowDown");
  await selectedBranch.getByText("topic/fix-login").waitFor();
  await search.press("ArrowUp");
  await selectedBranch.getByText("another/topic/fix").waitFor();
  await search.fill("tfxlg");
  await selectedBranch.getByText("topic/fix-login").waitFor();
  await search.fill("topic/fix login");
  await selectedBranch.getByText("topic/fix-login").waitFor();
  assert.equal(
    await dialog.getByRole("button", { name: /Create and switch/ }).count(),
    0,
  );
  git(cwd, "branch", "topic/fast-reload");
  await search.fill("topic/fast reload");
  await dialog.getByText("No matching local branches.").waitFor();
  await button("Create and switch to topic/fast-reload").waitFor();
  await dialog.getByRole("button", { name: "Refresh", exact: true }).click();
  await selectedBranch.getByText("topic/fast-reload").waitFor();
  assert.equal(await search.inputValue(), "topic/fast reload");
  await search.fill("topic/fast");
  await button("Create and switch to topic/fast").click();
  await details();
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
  await details();
  await button("Commit").click();
  await button("Open pull request").click();
  await dialog.getByRole("textbox", { name: "Target branch" }).waitFor();
  await button("Cancel").click();
  await details();
  await panel.getByRole("button", { name: "topic/fast", exact: true }).click();
  await search.fill(original);
  await selectedBranch.getByText(original, { exact: true }).waitFor();
  await search.press("Enter");
  await details();
  await panel.getByRole("button", { name: original, exact: true }).waitFor();
  assert.equal(git(cwd, "branch", "--show-current").trim(), original);
  await button("New action").click();
  await dialog.getByLabel("Action name", { exact: true }).fill("Quick check");
  await dialog.getByLabel("Command", { exact: true }).fill("echo workspace-ok");
  await button("Save action").click();
  await dialog.getByRole("button", { name: "Edit Quick check" }).waitFor();
  await button("Close").click();
  await details();
  await button("Run Quick check").click();
  await page.getByText("Quick check · Exit 0", { exact: true }).waitFor();
  await button("Close action output").click();
  await button("Add surface").click();
  await button("Terminal").click();
  await right.locator(".shell-screen[data-connected=true]").waitFor();
  await tab("Diff").click();
  await tab("Terminal").click();
  await right.locator(".shell-screen[data-connected=true]").waitFor();
  await button("Move terminal to bottom").click();
  await page.getByRole("region", { name: "Worktree terminal" }).waitFor();
  assert.equal(await tab("Terminal").count(), 0);
  console.log(
    "Workspace tabs, project actions, terminal docking, branch, commit, push and PR controls passed.",
  );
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
