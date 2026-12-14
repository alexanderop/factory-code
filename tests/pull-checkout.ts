import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { readPrompt } from "./rich-composer.ts";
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
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-checkout-"));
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

git(repo, "remote", "add", "origin", "https://github.com/acme/demo.git");

writeFileSync(
  join(home, "gh"),
  readFileSync("tests/fixtures/pull-github.mjs"),
  { mode: 0o755 },
);

const bare = join(home, "remote.git");
const author = join(home, "author");
const origin = "https://github.com/acme/demo.git";

git(repo, "config", "user.name", "Test");

git(repo, "config", "fetch.prune", "true");

git(repo, "config", "user.email", "test@example.org");

git(home, "clone", "--bare", repo, bare);

git(home, "clone", bare, author);

git(author, "switch", "-c", "topic");

writeFileSync(join(author, "feature.txt"), "on PR\n");

git(author, "add", "feature.txt");

git(
  author,
  "-c",
  "user.name=Demo",
  "-c",
  "user.email=demo@example.org",
  "commit",
  "-m",
  "Add topic",
);

const sha = git(author, "rev-parse", "HEAD").trim();

git(author, "push", "origin", "HEAD:refs/heads/topic", "HEAD:refs/pull/7/head");

const rev = (ref: string) => git(bare, "rev-parse", ref).trim();
const original = git(repo, "rev-parse", "HEAD").trim();
const head = join(home, "head");

writeFileSync(head, sha);

writeFileSync(join(repo, "notes.txt"), "keep staged");

git(repo, "add", "notes.txt");

writeFileSync(join(repo, "notes.txt"), "and unstaged");

const index = () => readFileSync(join(repo, ".git", "index"));
const before = index();
const fetchHead = join(repo, ".git", "FETCH_HEAD");

writeFileSync(fetchHead, "keep existing fetch metadata");

const branches = () =>
  git(repo, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((l) => l.startsWith("worktree "));

const baseBranches = branches();

writeFileSync(
  join(home, "git"),
  `#!/bin/sh
set -eu
PATH="${"$"}{PATH#*:}"
export PATH
for arg in "$@"; do
 case "$arg" in
  fetch|push) exec git -c "url.$FACTORY_CODE_HOME/remote.git.insteadOf=${origin}" "$@" ;;
 esac
done
exec git "$@"
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
cat > "$FACTORY_CODE_HOME/agent-input"
if grep -q 'Automatic pull request watch update' "$FACTORY_CODE_HOME/agent-input"; then
  echo wake >> "$FACTORY_CODE_HOME/wakes"
  if [ -f "$FACTORY_CODE_HOME/stop-watch" ]; then
    "${process.execPath}" "${join(import.meta.dirname, "context-client.ts")}" stop-watch "$@"
  fi
  printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Investigated CI failure"}}' '{"type":"turn.completed"}'
  exit 0
fi
pwd > "$FACTORY_CODE_HOME/agent-cwd"
test "$(cat feature.txt)" = "on PR"
echo "updated by codex" >> feature.txt
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Updated PR worktree"}}' '{"type":"turn.completed"}'
`,
  { mode: 0o755 },
);

const boot = () =>
  spawn(process.execPath, ["server/main.ts"], {
    env: {
      ...process.env,
      PATH: home + ":" + process.env.PATH,
      FACTORY_CODE_HOME: home,
      FACTORY_CODE_PORT: "0",
      FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
      GIT_ALLOW_PROTOCOL: "file",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });

let server = boot();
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

  await page.goto(url);
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  const marker = join(home, "pr-setup");
  await click("Project actions");
  await click("New action");
  await field("Action name").fill("Record PR directory");
  await field("Command").fill('pwd -P > "$FACTORY_CODE_HOME/pr-setup"');
  await page
    .getByRole("switch", { name: "Run when a worktree is created" })
    .click();
  await page
    .getByRole("switch", { name: "Wait for success before starting the agent" })
    .click();
  await click("Save action");
  await button("Edit Record PR directory").waitFor();
  await click("Close");
  const input = join(home, "agent-input");
  await field("Message").fill("Original draft");
  await click("Pull requests");
  await button("Open #7 Fix sorting").waitFor();
  const search = field("Search pull requests");
  await search.fill("https://github.com/acme/demo/pull/7/files#diff-test");
  await button("Go to #7").waitFor();
  await search.press("Enter");
  await click("Work on PR");
  await click("Cancel");
  assert.deepEqual(branches(), baseBranches);
  await click("Work on PR");
  writeFileSync(head, original);
  await click("Create PR worktree");
  await page.getByText(/Pull request changed\. Load new commits/).waitFor();
  assert.deepEqual(branches(), baseBranches);
  writeFileSync(head, sha);
  git(bare, "update-ref", "refs/pull/7/head", original);
  await click("Create PR worktree");
  await page.getByText(/Fetched a different PR revision/).waitFor();
  assert.deepEqual(branches(), baseBranches);
  git(bare, "update-ref", "refs/pull/7/head", sha);
  await click("Create PR worktree");
  await see("Pull request worktree ready");
  assert(!existsSync(input));
  assert(!existsSync(marker));
  assert.equal(branches().length, 2);
  const cwd = branches()[1].slice("worktree ".length);
  assert.equal(git(cwd, "rev-parse", "HEAD").trim(), sha);
  assert.equal(git(repo, "for-each-ref", "refs/factory-code/pulls"), "");
  assert.equal(git(repo, "for-each-ref", "refs/remotes/origin"), "");
  assert.equal(readFileSync(fetchHead, "utf8"), "keep existing fetch metadata");
  assert(before.equals(index()));
  assert.equal(git(repo, "rev-parse", "HEAD").trim(), original);
  assert.equal(git(repo, "branch", "--show-current").trim(), "main");
  assert.equal(readFileSync(join(repo, "notes.txt"), "utf8"), "and unstaged");
  assert.equal(git(repo, "show", ":notes.txt"), "keep staged");
  await click("Explore files");
  await click("Open feature.txt");
  await field("Edit feature.txt").waitFor();
  await click("Activity");
  await page.reload();
  await see("Pull request worktree ready");
  await page.getByRole("link", { name: "PR #7" }).click();

  const local = page.getByRole("button", {
    name: /^Open local thread factory-code/,
  });

  await local.click();
  assert(!existsSync(input));
  await field("Message").fill("Implement the requested fix");
  await click("Send request");
  await click("Start run");
  await see("Updated PR worktree");
  assert.equal(readFileSync(join(home, "agent-cwd"), "utf8").trim(), cwd);
  assert.match(readFileSync(input, "utf8"), /github.com\/acme\/demo\/pull\/7/);
  assert(readFileSync(input, "utf8").includes(sha));
  assert(!existsSync(join(repo, "feature.txt")));
  await page.keyboard.press("Control+d");
  await click("Source control");
  await click("Stage feature.txt");
  await field("Commit message").fill("Apply feedback");
  await click("Commit staged changes");
  await button("Inspect Apply feedback").waitFor();
  await click("Update PR branch");
  await click("Cancel");
  assert.equal(rev("topic"), sha);
  await click("Update PR branch");
  writeFileSync(head, original);
  await click("Push to PR");
  await page.getByText(/Pull request changed\. Load new commits/).waitFor();
  assert.equal(rev("topic"), sha);
  writeFileSync(head, sha);
  await click("Push to PR");
  await page.getByText(/Pushed .* to topic for review/).waitFor();
  const pushed = rev("topic");
  assert.equal(pushed, git(cwd, "rev-parse", "HEAD").trim());
  assert.equal(rev("topic~1"), sha);
  assert.equal(rev("refs/heads/main"), original);
  assert.equal(
    git(bare, "show", "topic:feature.txt"),
    "on PR\nupdated by codex\n",
  );
  writeFileSync(head, pushed);

  const palette = async (command: string) => {
    await page.keyboard.press("Control+k");
    await field("Search commands and threads").fill(command);
    await click(command);
  };

  const press = (keys: string) => page.keyboard.press(keys);
  const close = () => press("Escape");

  const copy = async (keys: string, expected: string | RegExp) => {
    await press(keys);
    const copied = await field("Shareable link").inputValue();

    if (expected instanceof RegExp) assert.match(copied, expected);
    else assert.equal(copied, expected);
    await close();
  };

  await copy("Control+Shift+k", "#7");
  await page
    .getByRole("link", { name: "PR #7" })
    .first()
    .click({ button: "right" });
  await click("Unlink from thread");
  await see("No linked pull requests.");
  await close();
  await copy("Control+Shift+c", /#threads\//);
  await page.reload();
  await page.getByRole("link", { name: "PR #7" }).first().click();
  await click("Link to thread");
  await button("Unlink from thread").waitFor();
  await page
    .getByRole("button", { name: /^Open local thread factory-code/ })
    .click();
  await palette("Linked items");
  const inputLink = field("Pull request link");
  await inputLink.fill("https://bad.example/acme/other/pull/7");
  assert.equal(await button("Link to thread").count(), 0);
  await inputLink.fill("https://github.com/acme/other/pull/7/files");
  await click("Link to thread");
  await button("Unlink from thread · acme/other#7").waitFor();
  await page.setViewportSize({ width: 360, height: 720 });
  const longName = "acme/" + "long-project-".repeat(6) + "repo#18";
  await inputLink.fill(longName);
  await click("Link to thread");
  await button("Unlink from thread · " + longName).waitFor();
  assert(
    await page
      .getByRole("dialog")
      .evaluate((node) =>
        Array.from(node.querySelectorAll(".dialog-body,.pr-card")).every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
      ),
  );
  await click("Unlink from thread · " + longName);
  await button("Unlink from thread · " + longName).waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1360, height: 875 });
  await close();
  await copy("Control+Shift+c", "https://github.com/acme/other/pull/7");
  await press("Control+k");
  await field("Search commands and threads").fill(
    'acme/other#7 "Implement the requested fix"',
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Fix sorting/ })
    .click();
  await click("Thread options");
  await click("Linked items");
  await click("Make primary · acme/demo#7");
  await button("Make primary · acme/other#7").waitFor();
  await click("Watch PR · acme/demo#7");
  await page.getByText(/incur model costs/).waitFor();
  await click("Cancel");
  assert.equal(await button("Check now · acme/demo#7").count(), 0);
  await click("Watch PR · acme/demo#7");
  await click("Start watching");
  await page.getByText(/Watching · 1 pending/).waitFor();
  await close();
  await page.reload();
  await see("Watching acme/demo#7");
  const wakes = join(home, "wakes");
  assert(!existsSync(wakes));
  writeFileSync(join(home, "ci-failed"), "yes");
  await click("Manage watches");
  await click("Check now · acme/demo#7");
  await page.getByText(/Watching · 0 pending · 1 failed/).waitFor();
  await close();
  await see("Investigated CI failure");
  assert.match(readFileSync(input, "utf8"), /Checks failed/);
  await click("Manage watches");
  await click("Check now · acme/demo#7");
  await click("Stop watching · acme/demo#7");
  await button("Watch PR · acme/demo#7").waitFor();
  assert.equal(readFileSync(wakes, "utf8"), "wake\n");
  await close();
  await copy("Control+Shift+c", "https://github.com/acme/demo/pull/7");
  await field("Message").fill("Check this PR");
  await palette("Copy PR prompt link");
  const link = await field("Shareable link").inputValue();
  assert.equal(
    new URLSearchParams(new URL(link).hash.slice(5)).get("pr"),
    "acme/demo/7",
  );
  await page.keyboard.press("Escape");
  await field("Message").fill("Existing notes");
  await press("Control+n");
  assert.equal(await field("Message").innerText(), "Original draft");
  const branch = git(cwd, "branch", "--show-current").trim();
  await page.goto(link);
  await click("Append to " + branch);
  assert.equal(
    await readPrompt(field("Message")),
    "Existing notes\n\nCheck this PR\n\n#7",
  );
  assert.equal(branches().length, 2);
  await palette("Open prompt link");
  await field("Prompt link").fill(
    "https://app.t3.codes/new?pr=acme/demo/7&prompt=Look%20at%20the%20fork",
  );
  await click("Review link");
  writeFileSync(join(home, "fork"), "yes");
  git(bare, "update-ref", "refs/pull/7/head", pushed);
  await click("Review PR for checkout");
  await see("Draft for a new PR worktree");
  assert.equal(branches().length, 2);
  await click("Work on PR");
  await page.getByText(/comes from a fork/).waitFor();
  await see('pwd -P > "$FACTORY_CODE_HOME/pr-setup"');
  await click("Create PR worktree with actions");
  await see("Pull request worktree ready");
  assert.equal(await readPrompt(field("Message")), "Look at the fork\n\n#7");
  assert.equal(readFileSync(join(home, "agent-cwd"), "utf8").trim(), cwd);
  await page.keyboard.press("Control+d");
  await click("Source control");
  await button("Refresh Git status").waitFor();
  assert.equal(await button("Update PR branch").count(), 0);
  assert.equal(branches().length, 3);
  const fork = readFileSync(marker, "utf8").trim();
  assert.notEqual(fork, cwd);
  assert(branches().includes("worktree " + fork));
  assert.equal(git(fork, "rev-parse", "HEAD").trim(), pushed);
  await button("Update fork branch").waitFor();
  await click("Pull PR updates");
  await click("Fast-forward from PR");
  await page
    .getByText(/Updated from other\/fork/)
    .first()
    .waitFor();

  rmSync(join(home, "ci-failed"));
  await palette("Linked items");
  await click("Watch PR · acme/demo#7");
  await click("Start watching");
  await page.getByText(/Watching · 1 pending/).waitFor();
  await close();
  await page.goto("about:blank");
  server.kill();
  await once(server, "exit");

  // Advance the persisted read time instead of sleeping two minutes. The
  // restarted server must dispatch the due wake without a browser command.
  const store = openStore(home, ["codex"]);

  try {
    const watched = store.state().runs.find((r) => r.watches?.length);
    assert(watched?.watches?.length);
    store.save({
      ...watched,
      watches: watched.watches.map((w) => ({ ...w, checked: 0 })),
    });
  } finally {
    store.close();
  }

  writeFileSync(join(home, "ci-failed"), "yes");
  writeFileSync(join(home, "stop-watch"), "yes");
  server = boot();
  const [next] = await once(server.stdout, "data");
  await page.goto(next.toString().trim().split(" ").at(-1));
  await see("Agent stopped watching");
  await see("Run completed");
  assert.equal(await button("Manage watches").count(), 0);
  assert.equal(readFileSync(wakes, "utf8"), "wake\nwake\n");
  assert.deepEqual(errors, []);
  console.log(
    "PR checkout and push passed with a bare remote, changed heads, dirty original checkout, shared PR prompt links, draft recovery, agent input, fork checks, watch deduplication, server restart and MCP unwatch.",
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
