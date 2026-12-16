import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
  cpSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-local-"));
const repo = join(home, "northstar");
const capture = process.env.FACTORY_SHOTS;

if (capture) mkdirSync(capture, { recursive: true });

mkdirSync(repo);

cpSync("starter", join(repo, "factory"), { recursive: true });

writeFileSync(
  join(repo, "factory/factory.yaml"),
  `schemaVersion: "0.2.0"
name: Checkout repair
repositories: [{owner: local, name: northstar}]
hooks:
  - format: factory-code
    repository: { owner: local, name: northstar }
    path: factory/protected
    strict: true
workerDefaults:
  harness: { type: codex, model: "" }
blueprint:
  worker: foreman
  start: { to: investigate }
  stages:
    investigate:
      worker: reviewer
      prompt: Reproduce the checkout issue and identify its cause.
      outputs: Reproduction and root cause.
      to: implement
    implement:
      worker: developer
      prompt: Fix the pricing calculation and add a regression test.
      inputs: The reproduction and root cause.
      outputs: A focused patch and test.
      to: review
    review:
      worker: reviewer
      prompt: Check the patch and explain the risks before verification.
      gates:
        release:
          prompt: Run the checkout tests?
          outputs: Approve to run tests or reject to stop.
      to:
        - {stage: verify, when: The reviewer approved testing}
        - {stage: end, when: No verification is needed}
    verify:
      worker: developer
      prompt: Run the checkout tests and report the actual result.
      to: end
`,
);

const broken = "export const total = (price, quantity) => price;\n";

writeFileSync(join(repo, "checkout.mjs"), broken);

git(repo, "init", "-b", "main");

git(repo, "remote", "add", "origin", "https://github.com/local/northstar.git");

mkdirSync(join(repo, "factory/protected"));

writeFileSync(
  join(repo, "factory/protected/hooks.yaml"),
  "afterWorker: [{name: Guard workflow, protect: [factory/]}]\n",
);

git(repo, "add", ".");

git(
  repo,
  "-c",
  "user.name=Demo",
  "-c",
  "user.email=demo@example.org",
  "commit",
  "-m",
  "Initial checkout",
);

// Only the provider is scripted. The server creates the worktree, persists the
// approval, routes the run and actually invokes the test runner in that worktree.
writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
[ "$1" = exec ] || exit 0
input=$(cat)
home="$FACTORY_CODE_HOME"
wait_for() {
  i=0
  until [ -e "$home/$1" ]; do
    i=$((i+1)); [ "$i" -lt 600 ] || exit 1
    sleep .05
  done
}
case "$input" in
  *"Evaluate the outgoing conditions for review"*)
    echo route >> "$home/calls"
    echo "$input" | grep -q "Approved"
    wait_for route
    result='[1,2]' ;;
  *"stage investigate · worker reviewer"*)
    echo investigate >> "$home/calls"
    node --input-type=module -e 'import {total} from "./checkout.mjs"; if(total(24,3)!==24) process.exit(1)'
    wait_for investigate
    result='Reproduced. Three $24 items cost **$24** instead of **$72**. The total ignores quantity.' ;;
  *"stage implement · worker developer"*)
    echo implement >> "$home/calls"
    echo 'export const total = (price, quantity) => price * quantity;' > checkout.mjs
    cat > checkout.test.mjs <<'TEST'
import { test } from "node:test";
import assert from "node:assert/strict";
import { total } from "./checkout.mjs";
test("three items", () => assert.equal(total(24, 3), 72));
test("one item", () => assert.equal(total(24, 1), 24));
test("empty cart", () => assert.equal(total(24, 0), 0));
TEST
    wait_for implement
    result='Fixed the calculation in **checkout.mjs** and added three regression tests.' ;;
  *"stage review · worker reviewer"*)
    echo review >> "$home/calls"
    wait_for review
    result='The patch only changes the total. The tests cover one item, multiple items and an empty cart.' ;;
  *"stage verify · worker developer"*)
    echo verify >> "$home/calls"
    wait_for verify
    if [ ! -e "$home/retry" ]; then echo "Test runner unavailable" >&2; exit 1; fi
    node --test checkout.test.mjs > "$home/results"
    result='**3 tests passed.** The checkout now charges $72 for three $24 items.' ;;
  *) exit 2 ;;
esac
printf '{"type":"item.completed","item":{"type":"agent_message","text":"%s"}}\\n' "$result"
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

const page = await browser.newPage({
  viewport: { width: 1360, height: 850 },
  deviceScaleFactor: capture ? 2 : 1,
  colorScheme: "dark",
});

await traceJourney(page);

page.setDefaultTimeout(7500);

const errors: string[] = [];

page.on("pageerror", (e) => errors.push(e.message));

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();
const advance = (stage: string) => writeFileSync(join(home, stage), "");

const shot = async (name: string) => {
  if (!capture) return;
  await page.mouse.move(2, 2);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(capture, name + ".png"),
    animations: "disabled",
    caret: "hide",
  });
};

const status = (name: string) =>
  page.getByRole("status").filter({ hasText: name }).first().waitFor();

try {
  const [output] = await once(server.stdout, "data");
  await page.goto(output.toString().trim().split(" ").at(-1));
  await button("Add project").first().click();
  await page.getByRole("textbox", { name: "~/Projects/my-app" }).fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  await button("Inspect Investigate").waitFor();
  await button("View factory workflow").getByText("Factory ready").waitFor();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Fix checkout totals for multiple items.");
  await shot("draft");
  await click("Send request");
  await status("Running · Investigate");
  await shot("investigate");
  advance("investigate");
  await status("Running · Implement");
  const pathPanel = page.getByRole("region", { name: "Factory path" });
  await pathPanel.getByText("1 of 4 done").waitFor();
  assert.equal(
    await button("Inspect Implement").getAttribute("aria-current"),
    "step",
  );
  await pathPanel.getByText("Guard workflow").waitFor();
  await page.getByText("1 hook passed", { exact: true }).click();
  await page
    .getByText("Hook · Guard workflow passed", { exact: true })
    .waitFor();
  await page.getByText("1 hook passed", { exact: true }).click();
  await shot("implement");
  advance("implement");
  await status("Running · Review");
  await shot("review");
  advance("review");
  await button("Approve & continue").waitFor();
  await page.reload();
  await button("Approve & continue").waitFor();
  assert.equal(existsSync(join(home, "results")), false);
  await pathPanel.getByText("2 of 4 done").waitFor();
  await pathPanel.getByText("Awaiting approval").waitFor();
  await shot("gate");
  await click("Blueprint");

  const journal = page.getByRole("region", {
    name: "Run history for this request",
  });

  await journal.getByText("Approval requested").waitFor();
  assert.equal(
    await journal
      .getByText("Hook · Guard workflow passed", { exact: true })
      .count(),
    3,
  );
  await shot("blueprint");
  await click("Review approval");
  await click("Toggle thread details");
  await page
    .getByRole("button", { name: /^Changes/ })
    .first()
    .click();
  await page.getByText("checkout.test.mjs", { exact: true }).first().waitFor();
  await shot("patch");
  await click("Activity");
  await page
    .getByRole("textbox", { name: "Approval note" })
    .fill("Patch reviewed. Run the tests.");
  await shot("decision");
  await click("Approve & continue");
  await status("Choosing a route");
  await shot("routing");
  advance("route");
  await status("Running · Verify");
  await shot("verify");
  advance("verify");
  await page.getByText("Retry stage · Verify").waitFor();
  await page.reload();
  await page.getByText("Retry stage · Verify").click();
  await button("Retry worker").scrollIntoViewIfNeeded();
  await shot("retry");
  advance("retry");
  await click("Retry worker");
  await page.getByText("Run completed", { exact: true }).waitFor();
  await status("Workflow complete");
  await shot("complete");
  await click("Blueprint");
  await journal.getByText("Rule 1 · The reviewer approved testing").waitFor();
  await shot("history");
  await click("Inspect Verify");
  await page.getByText("Stage prompt", { exact: true }).waitFor();
  await shot("inspect");
  assert.match(readFileSync(join(home, "results"), "utf8"), /pass 3/);
  assert.equal(
    readFileSync(join(home, "calls"), "utf8").trim(),
    "investigate\nimplement\nreview\nroute\nverify\nverify",
  );
  assert.equal(readFileSync(join(repo, "checkout.mjs"), "utf8"), broken);
  assert.equal(git(repo, "status", "--short"), "");
  assert.deepEqual(errors, []);
  console.log(
    "Local factory, reload, approval, ordered route, failed worker, isolated retry and real checkout tests passed.",
  );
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
