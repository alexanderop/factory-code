import { chromium } from "playwright";
import { join, resolve } from "node:path";
import { once } from "node:events";
import {
  existsSync,
  writeFileSync,
  readFileSync,
  mkdtempSync,
  cpSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { readFactory } from "../server/adapters/projects/factory.ts";
import { git } from "../server/adapters/workspace.ts";

// Exercise the user's current factory without registering or changing their checkout.
const root = resolve(process.argv[2] ?? "");
const source = readFactory(root);

assert(
  source?.path === ".github/factory/factory.yaml",
  "Pass the path to the Sketchcast checkout.",
);

const home = mkdtempSync(join(tmpdir(), "factory-code-routing-"));
const repo = join(home, "sketchcast");
const factory = join(repo, ".github/factory");

mkdirSync(factory, { recursive: true });

for (const part of ["factory.yaml", "workers", "stages"])
  cpSync(join(root, ".github/factory", part), join(factory, part), {
    recursive: true,
  });

cpSync(
  join(root, ".github/workflows/factory.yml"),
  join(repo, ".github/workflows/factory.yml"),
);

writeFileSync(
  join(home, "gh"),
  "#!" +
    process.execPath +
    "\n" +
    readFileSync(join(import.meta.dirname, "gh-fixture.cjs"), "utf8"),
  { mode: 0o755 },
);

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
cat > input.txt
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Local direct agent ready"}}'
`,
  { mode: 0o755 },
);

git(repo, "init", "-b", "main");

git(
  repo,
  "remote",
  "add",
  "origin",
  "https://github.com/alexanderop/sketchcast.git",
);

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

assert.deepEqual(readFactory(repo), source);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    GH_TOKEN: "fixture-only",
    GH_CONFIG_DIR: home,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_PORT: "0",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();

try {
  const [output] = await once(server.stdout, "data");

  const page = await browser.newPage({
    viewport: { width: 1366, height: 850 },
  });

  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = (name: string) => button(name).click();

  const follow = (n: number, to: string) =>
    click("Follow route " + n + " to " + to);

  await page.goto(output.toString().trim().split(" ").at(-1));
  await button("Approve & continue").waitFor();
  await button("Add project").first().click();
  await page.getByRole("textbox", { name: "~/Projects/my-app" }).fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  await click("Edit project factory");
  await page
    .getByText(".github/factory/factory.yaml", { exact: true })
    .waitFor();
  await page.getByText(/Local factory unavailable/).waitFor();
  const choices = page.getByRole("button", { name: /^Follow route/ });
  assert.deepEqual(
    await choices.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("title")),
    ),
    source.steps.find((s) => s.id === "intake")!.edges.map((edge) => edge.when),
  );

  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      path: join(process.env.TRACE_SCREEN, "intake.png"),
    });
  await page.setViewportSize({ width: 390, height: 810 });
  await button("Show sidebar").waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );

  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      path: join(process.env.TRACE_SCREEN, "compact.png"),
    });
  await follow(2, "feature-build");
  await page.setViewportSize({ width: 1366, height: 850 });
  await click("Show sidebar");
  await follow(1, "feature-checks");
  await follow(2, "feature-build");
  await page.getByText("#2 · rework", { exact: true }).waitFor();

  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      path: join(process.env.TRACE_SCREEN, "rework.png"),
    });
  await follow(3, "feature-plan");
  await click("Back");
  await follow(2, "blocked");
  await follow(1, "end");
  await page.getByText(/Reached end in 6 transitions/).waitFor();

  for (const [index, prefix] of [
    [1, "bug-fix"],
    [3, "feature"],
    [4, "refactoring"],
  ] as const) {
    await click("Restart");
    await follow(index, prefix + (index === 1 ? "-reproduce" : "-plan"));

    for (const stage of ["build", "checks", "review", "verify"])
      await follow(1, prefix + "-" + stage);
    await follow(1, "ship");
    await follow(1, "end");
    await page.getByText(/Reached end in 8 transitions/).waitFor();
  }

  await click("Restart");
  await click("Edit Intake");
  await click("Move route 3 up");
  await click("Routes");
  await button("Follow route 2 to feature-plan").waitFor();
  await click("Edit Intake");
  await click("Move route 2 down");
  await click("Routes");
  await follow(5, "blocked");
  await follow(1, "end");
  await page.getByText(/Reached end in 3 transitions/).waitFor();
  assert.equal(readFileSync(join(repo, source.path), "utf8"), source.source);
  await click("Run on GitHub Actions");
  await button("Review cloud run").waitFor();
  await click("Run on GitHub Actions");
  await click("Local");
  const message = page.getByRole("textbox", { name: "Message" });
  assert(await message.isEnabled());
  assert.equal(
    await page.getByRole("combobox", { name: "Workflow" }).inputValue(),
    "direct",
  );
  await message.fill("Try a direct thread");
  await click("Send request");
  await page.getByText(/Its network policy/).waitFor();
  await click("Start run");
  await page.getByText("Local direct agent ready", { exact: true }).waitFor();
  await page.keyboard.press("Control+n");
  await button("Run on Local").waitFor();
  await message.fill("Try a direct thread");

  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      path: join(process.env.TRACE_SCREEN, "local.png"),
      animations: "disabled",
    });
  await click("Run on Local");
  await click("GitHub Actions");
  await button("Review cloud run").waitFor();
  assert.equal(await message.inputValue(), "Try a direct thread");
  const prompt = "Fix the timeline\nPreserve the playhead.";
  await message.fill(prompt);

  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      animations: "disabled",
      path: join(process.env.TRACE_SCREEN, "github.png"),
    });
  await click("Review cloud run");
  await page.getByText(/public GitHub issue/).waitFor();

  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      path: join(process.env.TRACE_SCREEN, "confirm.png"),
    });
  await click("Cancel");
  const sent = join(home, "sent");
  assert(!existsSync(sent));
  await click("Review cloud run");
  await click("Create issue and run");
  await page.getByRole("link", { name: "Issue #101" }).waitFor();
  await click("Refresh status");
  await page.getByRole("link", { name: "PR #110" }).waitFor();
  await page.reload();
  await page.getByRole("link", { name: "Run log" }).waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Run log" }).getAttribute("href"),
    "https://github.com/alexanderop/sketchcast/actions/runs/99",
  );
  await page.keyboard.press("Control+n");
  await click("Run on Local");
  await click("GitHub Actions");
  await message.fill("#102");
  await click("Review cloud run");
  await page.getByText("Existing issue", { exact: true }).waitFor();
  await click("Label issue and run");
  await page.getByRole("link", { name: "Issue #102" }).waitFor();
  assert.deepEqual(
    readFileSync(sent, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
    [
      {
        endpoint: "/issues",
        body: { title: "Fix the timeline", body: "Preserve the playhead." },
      },
      { endpoint: "/issues/101/labels", body: { labels: ["factory:go"] } },
      { endpoint: "/issues/102/labels", body: { labels: ["factory:go"] } },
    ],
  );
  assert.deepEqual(errors, []);
  console.log(
    "GitHub Actions simulated CLI passed for confirmation, cancellation, new/existing issues and status after reload.",
  );
  console.log(
    "Sketchcast preview passed across " +
      source.steps.length +
      " stages, intake priorities, all playbooks, rework, escalation, blocked and ship.",
  );
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
