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

const home = mkdtempSync(join(tmpdir(), "factory-code-diffs-"));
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
  join(home, "codex"),
  `#!/bin/sh
set -eu
file="$FACTORY_CODE_HOME/turns"
touch "$file"
turn=$(wc -l < "$file" | tr -d ' ')
echo "$turn" >> "$file"
cat > "$FACTORY_CODE_HOME/message-$turn"
echo "$@" > "$FACTORY_CODE_HOME/args-$turn"
if [ "$turn" = "0" ]; then
  printf "needle one\\nline two\\n" > first.txt
  printf "needle twice needle\\n%s\\n" "${"long-line".repeat(62)}" > second.txt
  printf "%s\\n" "${Array.from({ length: 80 }, (_, i) => "row " + i).join("\n")}" >> second.txt
  printf "space only\\n" > space.txt
elif [ "$turn" = "1" ]; then
  printf "new version\\n" > second.txt
  printf "space   only\\n" > space.txt
fi
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Reply number '"$turn"'"}}' '{"type":"turn.completed"}'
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

  const message = field("Message");

  await page.goto(url);
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  async function send() {
    await click("Send request");
  }

  await message.fill("Create files");
  await send();
  await see("Reply number 0");
  await click("Toggle right panel");
  const side = page.getByRole("region", { name: "Right panel" });
  await side.getByRole("button", { name: "Diff", exact: true }).click();
  await click("Collapse all files");
  await side.getByRole("button", { name: "Expand first.txt" }).waitFor();
  await click("Expand all files");
  await side.getByRole("button", { name: "Collapse first.txt" }).waitFor();
  await click("Wrap diff lines");
  assert.ok(
    await side
      .locator(".diff")
      .evaluate((node) => node.scrollWidth <= node.clientWidth),
  );

  if (process.env.FACTORY_SHOTS) {
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "diff-side.png"),
    });
  }

  await click("Wrap diff lines");
  await click("Hide right panel");
  await message.fill("Revise one file");
  await send();
  await see("Reply number 1");
  await click("Settings");
  await click("Diffs & pull requests");

  for (const name of [
    "Colorblind palette",
    "Hide whitespace changes",
    "Collapse files by default",
    "Open changes on completion",
  ])
    await page.getByRole("switch", { name }).click();
  await page
    .getByRole("switch", { name: "Open changes on completion", checked: true })
    .waitFor();
  await click("Back to settings");
  await page.reload();
  await click("Review turn 2");
  await button("Expand second.txt").waitFor();
  assert.equal(await button("Expand first.txt").count(), 0);
  assert.equal(await button("Expand space.txt").count(), 0);
  assert.equal(await page.locator(".accessible-diff").count(), 1);
  const turns = page.getByRole("combobox", { name: "Review turn" });
  await turns.selectOption({ index: 1 });
  await button("Expand first.txt").waitFor();
  await click("Copy file path first.txt");
  await button("Copied path first.txt").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "first.txt",
  );
  await button("Expand first.txt").waitFor();
  await click("Expand all files");
  await button("Collapse first.txt").waitFor();
  await button("Collapse second.txt").waitFor();

  const patch = page.locator('[data-review-file="second.txt"]');

  const overflow = () =>
    patch
      .locator("pre")
      .evaluate((node) => node.scrollWidth - node.clientWidth);

  assert.ok((await overflow()) > 0);
  await click("Wrap diff lines");
  assert.equal(await overflow(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await overflow(), 0);
  assert.ok(
    await patch.evaluate((section) => {
      const feed = section.closest(".diff")!;
      const heading = section.querySelector(".patch-heading")!;
      feed.scrollTop +=
        section.getBoundingClientRect().top -
        feed.getBoundingClientRect().top +
        140;

      return (
        Math.abs(
          heading.getBoundingClientRect().top -
            feed.getBoundingClientRect().top,
        ) < 3
      );
    }),
  );

  if (process.env.FACTORY_SHOTS) {
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "diff-wrap-mobile.png"),
    });
  }

  await page.setViewportSize({ width: 1360, height: 875 });
  await click("Collapse all files");
  await button("Expand first.txt").waitFor();
  await button("Expand second.txt").waitFor();
  await click("Expand first.txt");
  await click("Collapse all files");
  await button("Expand all files").waitFor();
  await click("Split diff");
  await page.keyboard.press("Control+f");
  const search = field("Find in diff");
  await search.fill("Needle");
  await see("1 of 3");
  const hit = page.locator(".diff-hit.active");
  assert.equal(await hit.innerText(), "needle");
  await button("Collapse first.txt").waitFor();
  await button("Expand second.txt").waitFor();
  await click("Collapse first.txt");
  await button("Expand first.txt").waitFor();
  await search.press("Enter");
  await see("2 of 3");
  await button("Collapse second.txt").waitFor();
  await button("Expand first.txt").waitFor();
  await click("Unified diff");
  await see("2 of 3");
  await page
    .getByRole("button", { name: "Wrap diff lines", pressed: true })
    .waitFor();
  await click("Split diff");
  await search.press("Shift+Enter");
  await see("1 of 3");
  await search.press("Shift+Enter");
  await see("3 of 3");
  await search.press("Escape");
  await button("Expand first.txt").waitFor();
  await click("Expand first.txt");
  await page.locator('[data-review-file="first.txt"]').evaluate((section) => {
    const nodes = section.querySelectorAll(".patch-add .line-text");
    const range = document.createRange();
    range.setStart(nodes[0].firstChild!, 1);
    range.setEnd(nodes[1].firstChild!, 4);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    nodes[1].dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  });

  async function comment(body: string) {
    await click("Comment on selection");
    await field("Review comment").fill(body);
    await click("Add to message");
  }

  await comment("Guard the range");
  await message.getByRole("button", { name: /Review first.txt:1-2/ }).waitFor();
  await click("Review turn 1");
  await click("Open working file first.txt");
  await button("Open second.txt").waitFor();
  const refresh = Promise.withResolvers<void>();
  await page.route(
    "**/api/action",
    async (route) => {
      await refresh.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await click("Refresh files");

  try {
    await page
      .getByRole("button", { name: "Refresh files", disabled: true })
      .waitFor();
    await field("Edit first.txt").press("ControlOrMeta+a");
    await button("Comment on selection").waitFor();
  } finally {
    refresh.resolve();
  }

  await page
    .getByRole("button", { name: "Refresh files", disabled: false })
    .waitFor();
  await comment("From the editor");
  await message.getByRole("button", { name: /From the editor/ }).click();
  await page.getByText(/> needle one/).waitFor();
  await click("Done");
  await send();
  await click("Turn changes");
  await see("No changes during this turn.");
  const prompt = readFileSync(join(home, "message-2"), "utf8");
  assert.match(
    prompt,
    /Review first.txt:1-2\n> \+needle one\n> \+line two\nGuard the range/,
  );
  assert.match(
    prompt,
    /Review first.txt:1-2\n> needle one\n> line two\nFrom the editor/,
  );
  assert(!prompt.includes("@review("));
  assert.deepEqual(errors, []);
  console.log(
    "Turn history, diff preferences, cross-file find, range comments and agent input passed",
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
