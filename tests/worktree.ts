import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { git } from "../server/adapters/workspace.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  writeFileSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const home = mkdtempSync(join(tmpdir(), "factory-code-worktree-"));

writeFileSync(
  join(home, "gh"),
  `#!/bin/sh
case "$4" in
  repos/example/widgets/git/ref/heads/factory-code/*) cat "$FACTORY_CODE_HOME/ref.json";;
  repos/example/widgets/pulls)
    cat > "$FACTORY_CODE_HOME/pr.json"
    echo '{"number":31}';;
  *) exit 1;;
esac
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
    GIT_AUTHOR_NAME: "Example",
    GIT_AUTHOR_EMAIL: "demo@example.org",
    GIT_COMMITTER_NAME: "Example",
    GIT_COMMITTER_EMAIL: "demo@example.org",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const page = await browser.newPage();

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

page.setDefaultTimeout(6000);

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = (name: string) => button(name).click();
  await page.goto(url);
  await click("Approve & continue");
  await page.getByText("Run completed", { exact: true }).waitFor();
  const worktrees = join(home, "worktrees");
  const cwd = join(worktrees, readdirSync(worktrees)[0]);
  assert.equal(
    (await fetch(url + "/api/terminal", { method: "POST", body: "{}" })).status,
    403,
  );
  const connected = page.locator(".shell-screen[data-connected=true]");

  async function enter(command: string, expected: string) {
    await connected.waitFor();
    await page.keyboard.type(command);
    await page.keyboard.press("Enter");

    for (let i = 0; i < 100; i++) {
      try {
        if (
          readFileSync(join(cwd, "from shell.txt"), "utf8").trim() === expected
        )
          return;
      } catch {}

      await delay(25);
    }

    assert.fail("No shell output for " + expected);
  }

  await click("Toggle terminal");
  await enter(
    'export MY_VALUE=alpha; echo "$MY_VALUE" > "from shell.txt"',
    "alpha",
  );
  await click("Expand terminal");
  // Print a real diagnostic across terminal rows, then revisit the dirty buffer.
  const path = "diagnostic-" + "long-".repeat(34) + "end.txt";
  writeFileSync(join(cwd, path), "one\ntwo\nthree\nfour\n");
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type("echo ./" + path + "#L2-L3");
  await page.keyboard.press("Enter");
  const rows = page.locator(".xterm-rows");

  async function follow(suffix: string) {
    const row = rows.getByText(suffix).last();
    await row.waitFor();
    const box = await row.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 6, box.y + box.height / 2);
    await page.mouse.click(box.x + 6, box.y + box.height / 2);
  }

  await follow("#L2-L3");

  const diagnostic = page.getByRole("textbox", {
    name: "Edit " + path,
    exact: true,
  });

  await diagnostic.waitFor();
  await button("Expand terminal").waitFor();
  await page.waitForFunction(
    () => window.getSelection()?.toString() === "two\nthree",
  );
  await page.keyboard.type("replace");
  await button("Discard edits").waitFor();
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type("echo ./" + path + ":2:4");
  await page.keyboard.press("Enter");
  await follow(":2:4");
  await page.waitForFunction(
    () =>
      window.getSelection()?.anchorOffset === 3 &&
      window.getSelection()?.anchorNode?.textContent === "replace",
  );
  assert.equal(
    readFileSync(join(cwd, path), "utf8"),
    "one\ntwo\nthree\nfour\n",
  );
  await click("Discard edits");
  await button("Discard edits").waitFor({ state: "hidden" });
  rmSync(join(cwd, path));
  await click("Expand terminal");
  await click("Restore terminal");
  await click("Shell 2");
  await enter('echo "beta$MY_VALUE" > "from shell.txt"', "beta");
  await click("Kill terminal");
  await button("Reconnect").waitFor();
  await click("Hide terminal");
  await page.reload();
  await button("Toggle terminal").waitFor();
  await page.keyboard.press("Control+Backquote");
  await enter('echo "saved-$MY_VALUE" > "from shell.txt"', "saved-alpha");
  await click("Kill terminal");
  await button("Reconnect").waitFor();
  await click("Hide terminal");
  await page.keyboard.press("Control+d");
  await click("Source control");
  await click("Stage from shell.txt");
  await click("Unstage from shell.txt");
  await click("Stage from shell.txt");
  await page
    .getByRole("textbox", { name: "Commit message" })
    .fill("Worktree proof");
  assert.equal(await button("Staged").getAttribute("aria-pressed"), "true");
  await click("Commit staged changes");
  await click("Inspect Worktree proof");
  await page.getByText("+saved-alpha", { exact: true }).waitFor();
  assert.equal(git(cwd, "show", "HEAD:from shell.txt").trim(), "saved-alpha");
  assert.equal(
    git(join(home, "todo-app"), "rev-list", "--count", "HEAD").trim(),
    "1",
  );
  await click("Branch");
  await click("Split diff");
  await page.getByText("+saved-alpha", { exact: true }).waitFor();
  await click("Unified diff");
  const bare = join(home, "remote.git");
  git(home, "init", "--bare", bare);
  await click("Publish repository");
  await click("Existing");
  await page
    .getByRole("textbox", { name: "Remote URL or absolute path" })
    .fill(bare);
  await click("Connect and push");
  await page.getByText(/^Published /).waitFor();
  await page.keyboard.press("Control+d");
  await click("Refresh Git status");
  await click("Push branch");
  await click("Cancel");
  assert.equal(
    git(bare, "rev-parse", git(cwd, "branch", "--show-current").trim()),
    git(cwd, "rev-parse", "HEAD"),
  );
  await click("Push branch");
  await click("Push to origin");
  await page.getByText(/^Pushed /).waitFor();
  assert.equal(
    git(bare, "rev-parse", git(cwd, "branch", "--show-current").trim()),
    git(cwd, "rev-parse", "HEAD"),
  );
  await page.keyboard.press("Control+d");
  await click("Working tree");
  await button("Stage from shell.txt").waitFor({ state: "detached" });
  const branch = git(cwd, "branch", "--show-current").trim();
  const other = join(home, "other");
  git(home, "clone", "--branch", branch, bare, other);
  writeFileSync(join(other, "pulled.txt"), "remote change");
  git(other, "add", "pulled.txt");
  git(
    other,
    "-c",
    "user.name=A",
    "-c",
    "user.email=a@example.org",
    "commit",
    "-m",
    "Remote edit",
  );
  git(other, "push", "origin", branch);

  if (git(cwd, "status", "--porcelain").trim()) {
    git(cwd, "add", "-A");
    git(cwd, "stash", "push");
  }

  await click("Refresh Git status");
  await click("Pull changes");
  await click("Pull from origin");
  await page.getByText(/^Pulled origin/).waitFor();
  assert.equal(readFileSync(join(cwd, "pulled.txt"), "utf8"), "remote change");

  if (git(cwd, "stash", "list").trim()) git(cwd, "stash", "pop");
  await page.keyboard.press("Control+d");
  await click("Recorded");
  await page
    .getByRole("button", { name: /^Collapse / })
    .first()
    .waitFor();
  git(
    cwd,
    "remote",
    "set-url",
    "origin",
    "https://github.com/example/widgets.git",
  );
  await click("Refresh Git status");
  await click("Open pull request");
  await page
    .getByRole("textbox", { name: "Pull request title" })
    .fill("Worktree PR");
  await page
    .getByRole("textbox", { name: "Pull request description" })
    .fill("Draft from worktree");
  const ref = join(home, "ref.json");
  writeFileSync(ref, JSON.stringify({ object: { sha: "old" } }));
  await click("Create draft");
  await page.getByText(/Push the reviewed commit/).waitFor();
  writeFileSync(
    ref,
    JSON.stringify({ object: { sha: git(cwd, "rev-parse", "HEAD").trim() } }),
  );
  await click("Create draft");
  await page.getByRole("link", { name: "PR #31" }).waitFor();
  assert.deepEqual(JSON.parse(readFileSync(join(home, "pr.json"), "utf8")), {
    title: "Worktree PR",
    body: "Draft from worktree",
    base: "main",
    head: git(cwd, "branch", "--show-current").trim(),
    draft: true,
  });
  await page.keyboard.press("Control+Alt+p");
  await click("Create file");
  const filePath = page.getByRole("textbox", { name: "Workspace path" });
  await filePath.fill("created/test.txt");
  await click("Create");
  await page.getByRole("textbox", { name: "Edit created/test.txt" }).waitFor();
  await click("Move file");
  await filePath.fill("moved.txt");
  await click("Move");
  await page.getByRole("textbox", { name: "Edit moved.txt" }).waitFor();
  assert.equal(readFileSync(join(cwd, "moved.txt"), "utf8"), "");
  await click("Open external file");
  await page.getByLabel("Choose external file").setInputFiles({
    name: "outside.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("external read-only contents"),
  });
  await page.getByText("external read-only contents").waitFor();
  await click("Close");
  writeFileSync(
    join(cwd, "pixel.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  await click("Refresh files");
  await click("Open pixel.png");
  await page.getByRole("img", { name: "pixel.png" }).waitFor();
  await click("Browse src/");
  await button("Open src/todos.mjs").waitFor();
  await click("Parent directory");
  await page.getByRole("textbox", { name: "Find file" }).fill("shell");
  await click("Open from shell.txt");
  const editor = page.getByRole("textbox", { name: "Edit from shell.txt" });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("edited file");
  await button("Discard edits").waitFor();
  await page.keyboard.press("ControlOrMeta+s");
  await button("Reload file").waitFor();
  assert.equal(
    readFileSync(join(cwd, "from shell.txt"), "utf8"),
    "edited file",
  );
  await editor.click();
  await page.keyboard.type("changed");
  await button("Discard edits").waitFor();
  writeFileSync(join(cwd, "from shell.txt"), "external edit");
  await click("Save file");
  await page.getByText(/File changed on disk/).waitFor();
  await click("Compare with disk");
  await page.getByText(/Changed on disk · your edits/).waitFor();
  await page.getByText("external edit", { exact: true }).waitFor();
  assert.match(await editor.innerText(), /changed/);
  assert.equal(
    readFileSync(join(cwd, "from shell.txt"), "utf8"),
    "external edit",
  );
  await click("Discard edits");
  await editor.getByText("external edit").waitFor();
  await click("Thread options");
  await page.getByRole("textbox", { name: "Thread group" }).fill("Quality");
  await click("Save group");
  await click("Thread options");
  await click("Pin thread");
  await page.getByRole("heading", { name: /Pinned · Quality/ }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: /Pinned · Quality/ }).waitFor();
  await click("Thread options");
  await click("Snooze thread");
  await click("Indefinitely");
  await button("Snoozed (1)").waitFor();
  await page.reload();
  await click("Filter threads");
  await click("Snoozed");
  await page.getByRole("heading", { name: /Snoozed · Quality/ }).waitFor();
  await page.keyboard.press("Control+Alt+s");
  await click("Wake thread");
  await page.getByText("No matching threads").waitFor();
  await click("Clear filters");
  await page.getByRole("heading", { name: /Pinned · Quality/ }).waitFor();
  await click("Settings");
  await click("Threads");
  const presets = page.getByRole("textbox", { name: "Snooze options" });
  await presets.fill("0 hours");
  assert.equal(await button("Save thread settings").isEnabled(), false);
  await presets.fill("2 hours, 9:00 PM tomorrow");
  await page.getByRole("spinbutton", { name: "Inactive days" }).fill("14");
  await page.getByRole("switch", { name: "Keep threads with a PR" }).click();
  await click("Save thread settings");
  await click("Threads");
  assert.equal(await presets.inputValue(), "2 hours, 9:00 PM tomorrow");
  assert.equal(
    await page
      .getByRole("switch", { name: "Keep threads with a PR" })
      .isChecked(),
    true,
  );
  await click("Close");
  await click("Thread options");
  const never = page.getByRole("switch", { name: "Never auto-settle" });
  await never.click();
  await page
    .getByRole("switch", { name: "Never auto-settle", checked: true })
    .waitFor();
  await click("Snooze thread");
  await click("2 hours");
  await button("Snoozed (1)").waitFor();
  await click("Thread options");
  await click("Wake thread");
  await page.getByRole("heading", { name: /Pinned · Quality/ }).waitFor();
  await click("Thread options");
  await click("Settle thread");
  await click("Settled (1)");
  await page.getByRole("heading", { name: /Settled · Quality/ }).waitFor();
  await click("Filter threads");
  await click("Settled");
  await click("Thread options");
  await click("Reopen thread");
  await page.getByText("No matching threads").waitFor();
  await click("Clear filters");
  await page.getByRole("heading", { name: /Active · Quality/ }).waitFor();
  await click("Add project");
  await click("New project");
  const name = page.getByRole("textbox", { name: "Project folder name" });
  await name.fill("fresh-project");
  await click("Create and open");
  await page
    .getByRole("main")
    .getByRole("button", { name: "fresh-project" })
    .first()
    .waitFor();
  const project = join(home, "projects", "fresh-project");
  assert.equal(git(project, "show", "HEAD:README.md"), "# fresh-project\n");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Add project" })
    .click();
  await click("Git URL");
  await name.fill("copy");
  await page.getByRole("textbox", { name: "Repository URL" }).fill(project);
  await click("Clone and open");
  await page
    .getByRole("main")
    .getByRole("button", { name: "copy", exact: true })
    .first()
    .waitFor();
  assert.equal(
    git(join(home, "projects", "copy"), "rev-parse", "HEAD"),
    git(project, "rev-parse", "HEAD"),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Worktree journey passed with wrapped terminal links, line and column navigation and unsaved changes.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error((await page.locator("body").innerText()).slice(-900), errors);
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
