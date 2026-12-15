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
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-pulls-"));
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

await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);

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

  const combo = (name: string) =>
    page.getByRole("combobox", { name, exact: true });

  const read = (name: string) =>
    JSON.parse(readFileSync(join(home, name), "utf8"));

  // Let the new project replace the example thread's workspace controls.
  await combo("Workflow").waitFor();
  const open = () => click("Open #7 Fix sorting");
  await click("Toggle right panel");
  const right = page.getByRole("region", { name: "Right panel" });
  await right
    .getByRole("button", { name: "Pull requests", exact: true })
    .click();
  await right.getByRole("button", { name: "Open #8 Refresh icons" }).waitFor();
  await click("Open Pull requests in main view");
  await button("Open #8 Refresh icons").waitFor();
  await field("Search pull requests").fill("sorting");
  await button("Open #8 Refresh icons").waitFor({ state: "hidden" });
  await field("View name").fill("My fixes");
  await click("Save current view");
  await see("View saved.");
  await open();
  await see("Sort the results alphabetically.");

  await page.route("**/api/pulls", (route) => route.abort());
  await click("Refresh pull requests");
  await see("Offline copy. Refresh before publishing.");
  await see("Sort the results alphabetically.");
  await page.unroute("**/api/pulls");
  await click("Refresh pull requests");
  await page
    .getByText("Offline copy. Refresh before publishing.", { exact: true })
    .waitFor({ state: "hidden" });

  if (process.env.PULL_SCREENSHOT)
    await page.screenshot({
      path: join(process.env.PULL_SCREENSHOT, "pull.png"),
    });
  await click("Review URL");
  await field("Review URL template").fill(
    "https://review.example/{repo}/pull/{number}",
  );
  await click("Save link");
  assert.equal(
    await page.getByRole("link", { name: "Open review" }).getAttribute("href"),
    "https://review.example/acme/demo/pull/7",
  );
  await click("Enable auto-merge");
  await click("Confirm change");
  await button("Disable auto-merge").waitFor();
  await click("Join merge queue");
  await click("Confirm change");
  await button("Leave merge queue").waitFor();
  await click("Discussion (2)");
  await see("Ready for review");
  await see("Is this stable?");
  await field("Reply on lib/sort.ts").fill("Verified locally.");
  await click("Publish reply");
  await see("Reply published.");
  assert.deepEqual(
    read("addPullRequestReviewThreadReply.json").body,
    "Verified locally.",
  );
  await click("Resolve conversation");
  await button("Reopen conversation").waitFor();
  await click("Commits (1)");
  await see("Alphabetical order");
  await click("Checks (2)");
  await see("Preview");
  await page.getByRole("link", { name: "Tests" }).waitFor();
  await click("Code (1)");

  if (process.env.PULL_SCREENSHOT)
    await page.screenshot({
      path: join(process.env.PULL_SCREENSHOT, "code.png"),
    });
  await click("Copy file path lib/sort.ts");
  await button("Copied path lib/sort.ts").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "lib/sort.ts",
  );
  await click("Collapse lib/sort.ts");
  await click("Expand lib/sort.ts");
  await click("Mark viewed lib/sort.ts");
  await button("Expand lib/sort.ts").waitFor();
  assert.equal(read("viewed.json"), true);
  await click("Mark unviewed lib/sort.ts");
  await click("Comment on lib/sort.ts:1 (removed)");
  await field("Line comment").fill("Preserve the previous behavior");
  await click("Save draft comment");
  await click("Review (1)");
  await field("Review summary").fill("Check this first");
  await click("Overview");
  assert(!existsSync(join(home, "review.json")));
  await page.reload();
  await click("Pull requests");
  await combo("Pull request project").selectOption({ label: "plain" });
  await click("My fixes");
  await open();
  await click("Review (1)");
  await see("Preserve the previous behavior");

  if (process.env.PULL_SCREENSHOT) {
    await page.setViewportSize({ width: 430, height: 834 });
    await page.screenshot({
      path: join(process.env.PULL_SCREENSHOT, "narrow.png"),
    });
    await page.setViewportSize({ width: 1360, height: 875 });
  }

  assert.equal(await field("Review summary").inputValue(), "Check this first");
  await click("Submit review");
  writeFileSync(join(home, "moved"), "yes");
  await click("Publish review");
  await button("Load new commits").waitFor();
  assert(!existsSync(join(home, "review.json")));
  assert(await button("Submit review").isDisabled());
  await click("Load new commits");
  await click("Keep as summary");
  assert.match(
    await field("Review summary").inputValue(),
    /previous revision.*\nPreserve/,
  );
  await click("Code (1)");
  await see("Changed");
  await page.keyboard.press("ControlOrMeta+f");
  await field("Find in diff").fill("items");
  await see("1 of 3");
  await field("Find in diff").press("Escape");
  const first = button("Comment on lib/sort.ts:1");
  const second = button("Comment on lib/sort.ts:2");
  await second.scrollIntoViewIfNeeded();

  const start = await first.boundingBox(),
    end = await second.boundingBox();

  assert(start && end);
  await page.mouse.move(start.x + start.width + 12, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width + 48, end.y + end.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  await click("Comment on selection");
  await field("Line comment").fill("Keep sorting");
  await click("Save draft comment");
  await click("Review (1)");
  await combo("Review decision").selectOption("REQUEST_CHANGES");
  await field("Review summary").fill("Check the results");
  await click("Submit review");
  await click("Publish review");
  await see("Review submitted.");
  await see("Final review");
  assert.deepEqual(read("review.json"), {
    event: "REQUEST_CHANGES",
    commit_id: "d".repeat(40),
    body: "Check the results",
    comments: [
      {
        path: "lib/sort.ts",
        side: "RIGHT",
        line: 2,
        start_line: 1,
        start_side: "RIGHT",
        body: "Keep sorting",
      },
    ],
  });
  await click("Overview");
  await click("Request reviewers");
  await field("GitHub usernames").fill("@alex, alex");
  await click("Send requests");
  await see("alex");
  assert.deepEqual(read("reviewers.json"), { reviewers: ["alex"] });
  await combo("Merge method").selectOption("squash");
  await click("Merge pull request");
  await click("Cancel");
  assert(!existsSync(join(home, "merge.json")));
  await click("Merge pull request");
  await click("Confirm merge");
  await see("merged");
  assert.deepEqual(read("merge.json"), {
    sha: "d".repeat(40),
    merge_method: "squash",
  });
  assert.deepEqual(errors, []);
  console.log(
    "GitHub fixture passed PR filters, checks, commits, viewed files, persistent drafts, stale review protection, requests and merge.",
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
