import { Action } from "../shared/contracts.ts";
import { factoryClient } from "../shared/client.ts";
import { chromium } from "playwright";
import { join, resolve } from "node:path";
import { once } from "node:events";
import {
  readdirSync,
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

const original = join(root, ".github/factory");

for (const part of readdirSync(original)) {
  if (part === "node_modules") continue;
  cpSync(join(original, part), join(factory, part), { recursive: true });
}

cpSync(
  join(original, "node_modules/yaml"),
  join(factory, "node_modules/yaml"),
  { recursive: true, dereference: true },
);

cpSync(join(root, ".claude/skills"), join(repo, ".claude/skills"), {
  recursive: true,
});

writeFileSync(join(repo, ".gitignore"), ".factory/\nnode_modules/\n.verify/\n");

const cache = readdirSync(join(root, ".factory")).find((key) =>
  key.startsWith("pstack-"),
);

assert(cache, "Prepare the pinned skills with line.mjs pstack first.");

// Only the disposable project can use the offline line. It runs the real
// local entry point and git protocol without a provider, install or network.
const script = join(factory, "local.mjs");

cpSync(
  join(import.meta.dirname, "sketchcastQuestions.mjs"),
  join(factory, "questions-fixture.mjs"),
);

writeFileSync(
  script,
  'import "./questions-fixture.mjs"; process.argv.push("--fake"); process.env.FACTORY_PSTACK=' +
    JSON.stringify(join(root, ".factory", cache)) +
    ";\n" +
    readFileSync(script, "utf8"),
);

writeFileSync(join(home, "claude"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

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

assert(source.sketchcastRunner);

assert.doesNotMatch(source.source, /playbook/i);

assert.deepEqual(readFactory(repo)?.workers, source.workers);

// Reproduce a direct thread saved before this project had a supported runner.
const manifest = join(repo, source.path);

writeFileSync(
  manifest,
  source.source.replace('schemaVersion: "0.2.0"', 'schemaVersion: "0.1"'),
);

git(repo, "add", ".");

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

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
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
  const pathPanel = page.getByRole("region", { name: "Factory path" });

  const showPanel = async () => {
    if (
      (await button("Toggle right panel").getAttribute("aria-pressed")) ===
      "false"
    )
      await click("Toggle right panel");
    await pathPanel.waitFor();
  };

  const capture = async (name: string) => {
    if (process.env.TRACE_SCREEN)
      await page.screenshot({
        path: join(process.env.TRACE_SCREEN, name + ".png"),
        animations: "disabled",
      });
  };

  const message = page.getByRole("textbox", { name: "Message" });
  const workflow = page.getByRole("combobox", { name: "Workflow" });
  const request = "Can we add language support for Brazil, please?";
  await page.getByText(/This project uses schemaVersion "0.1"/).waitFor();
  assert.equal(await workflow.inputValue(), "factory");
  await message.fill(request);
  await message.press("Enter");
  await button("Dismiss error").waitFor();
  assert(!existsSync(join(home, "factory-runs")));
  await click("Dismiss error");
  await workflow.selectOption("direct");
  await message.press("Enter");
  await page.getByText("Local direct agent ready", { exact: true }).waitFor();
  await page.getByText(/Factory unavailable .*schemaVersion "0.1"/).waitFor();
  writeFileSync(manifest, source.source);
  await click("Refresh factory");
  await page.getByText(/sketchcast factory detected/).waitFor();
  await page.reload();
  await page.getByText(/sketchcast factory detected/).waitFor();
  await message.fill("Keep this follow-up");
  await capture("direct");
  await click("Copy request to factory draft");
  await button("Enable project runner").waitFor();
  assert.equal(await message.innerText(), request);
  assert.equal(await workflow.inputValue(), "factory");
  assert(!existsSync(join(home, "factory-runs")));
  await showPanel();
  await pathPanel.getByText("Feature", { exact: true }).click();
  await pathPanel.getByText(/A new capability/).waitFor();
  assert.deepEqual(
    await pathPanel
      .getByRole("button", { name: /^Inspect / })
      .evaluateAll((nodes) => nodes.map((el) => el.getAttribute("aria-label"))),
    [
      "Inspect Intake",
      "Inspect Plan",
      "Inspect Build",
      "Inspect Checks",
      "Inspect Review",
      "Inspect Verify",
    ],
  );
  await pathPanel.getByText("Blueprint routes", { exact: true }).waitFor();
  await capture("blueprint-routes");
  await pathPanel.getByText("Feature", { exact: true }).click();
  await click("Edit project factory");
  await page
    .getByText(".github/factory/factory.yaml", { exact: true })
    .waitFor();
  await page.getByText(/Local project runner available/).waitFor();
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
  await button("Hide sidebar").waitFor();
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
  assert(await message.isEnabled());
  assert.equal(
    await page.getByRole("combobox", { name: "Workflow" }).inputValue(),
    "factory",
  );
  await click("Unsent draft · sketchcast · " + request);
  await showPanel();
  await button("View factory workflow").getByText("3 routes").waitFor();
  await capture("detected");
  assert.equal(await message.innerText(), request);
  await message.press("Enter");
  await page
    .getByText(/Enable this project’s local factory runner before sending/)
    .first()
    .waitFor();
  assert(!existsSync(join(home, "factory-runs")));
  await click("Enable project runner");
  await button("Disable project runner").waitFor();
  await capture("enabled");
  await page.setViewportSize({ width: 390, height: 810 });
  await button("View factory workflow").waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await capture("mobile");
  await page.setViewportSize({ width: 1366, height: 850 });
  await message.press("Enter");
  assert.equal(await page.getByRole("dialog").count(), 0);
  const card = page.getByRole("group", { name: "Factory questions" });
  const answer = card.getByRole("textbox", { name: "Custom answer" });
  const submit = button("Send answers and rerun");
  await card.getByText("Intake · Waiting for your input").waitFor();
  await showPanel();
  await page.getByText("Needs input · Intake").waitFor();
  assert.equal(await button("Approve & continue").count(), 0);
  assert.equal(await button("Narration").getAttribute("aria-pressed"), "false");
  await button("Narration").getByText("Recommended").waitFor();
  await capture("questions");
  await click("Narration");
  await answer.fill("Also align recordings");
  const client = factoryClient(new URL(page.url()).origin);

  const project = (await client.state()).projects.find(
    (p) => p.name === "sketchcast",
  );

  assert(project);
  writeFileSync(manifest, source.source + "\n# Updated blueprint\n");
  await client.act(Action.cases.Refresh.make({ id: project.id }));
  await page.reload();
  await card.waitFor();
  assert.equal(await answer.inputValue(), "Also align recordings");
  assert.equal(await button("Narration").getAttribute("aria-pressed"), "true");
  await click("Next question");
  await click("Choose per video");
  await answer.fill("Use a Brazilian accent");
  await click("Next question");
  assert(await submit.isDisabled());
  await page.setViewportSize({ width: 390, height: 810 });
  await click("Not applicable");
  await capture("questions-mobile");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.setViewportSize({ width: 1366, height: 850 });
  await card.getByText(/The project runner changed/).waitFor();
  assert(await submit.isEnabled());
  assert.equal(await button("Enable project runner").count(), 0);
  await capture("updated-runner");
  assert.equal(readdirSync(join(home, "factory-runs")).length, 1);
  await submit.click();
  await card.getByText("Review · Waiting for your input").waitFor();
  await answer.fill("Keep English as default");
  await submit.click();
  const applied = page.getByText(/Applied the .* patch to your worktree/);
  await applied
    .first()
    .waitFor({ timeout: 20000 })
    .catch(async (error) => {
      console.error((await page.locator("body").innerText()).slice(-1800));
      throw error;
    });
  await showPanel();
  assert.equal(await button("Copy request to factory draft").count(), 0);

  const requests = readdirSync(join(home, "factory-runs")).map((run) =>
    readFileSync(join(home, "factory-runs", run, "request.md"), "utf8"),
  );

  assert.equal(requests.length, 3);
  assert(requests.includes(request));

  const answered = requests.find((text) =>
    text.includes("Keep English as default"),
  );

  assert(answered);
  assert(answered.startsWith(request + "\n\n## Answers from the owner"));
  assert(answered.includes("Narration\nAlso align recordings"));
  assert(answered.includes("Choose per video\nUse a Brazilian accent"));
  assert(answered.includes("Not applicable"));
  await pathPanel.getByText("Bug fix", { exact: true }).waitFor();
  await pathPanel.getByText("Standard", { exact: true }).waitFor();
  assert.equal(
    await pathPanel
      .getByRole("button", { name: "Inspect Build", exact: true })
      .count(),
    1,
  );
  assert.equal(
    await pathPanel
      .getByRole("button", { name: "Inspect Plan", exact: true })
      .count(),
    0,
  );
  await pathPanel
    .getByRole("button", { name: "Inspect Apply patch", exact: true })
    .waitFor();
  await page.getByText("Patch applied locally", { exact: true }).waitFor();
  await page.getByText("Blueprint route · Bug fix", { exact: true }).waitFor();
  await capture("finished");

  const receipt = page
    .locator("summary")
    .filter({ hasText: "Review" })
    .filter({ hasText: "Reviewer" });

  await receipt.click();
  await page.getByText(/Review complete ·/).waitFor();
  await receipt.click();
  await page.reload();
  await showPanel();
  await pathPanel.getByText("Bug fix", { exact: true }).waitFor();
  assert(!existsSync(join(repo, "factory-fake.txt")));
  writeFileSync(script, readFileSync(script, "utf8") + "\n// Updated runner\n");
  await client.act(Action.cases.Refresh.make({ id: project.id }));
  await page.reload();
  await message.fill("Refine the change");
  await message.press("Enter");
  await applied.nth(1).waitFor({ timeout: 20000 });
  console.log("Sketchcast project runner applied both offline patches.");
  await page.keyboard.press("Control+Shift+n");
  await button("Run on Local").waitFor();
  await button("Disable project runner").waitFor();
  await click("Disable project runner");
  await button("Enable project runner").waitFor();
  await message.fill("Try a cloud run");
  await client.act(Action.cases.Refresh.make({ id: project.id }));
  assert.equal(
    (await client.state()).projects.find((p) => p.id === project.id)
      ?.trustedRunner,
    undefined,
  );
  await page.reload();
  await button("Enable project runner").waitFor();

  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      path: join(process.env.TRACE_SCREEN, "local.png"),
      animations: "disabled",
    });
  await click("Run on Local");
  await click("GitHub Actions");
  await button("Review cloud run").waitFor();
  assert.equal(await message.innerText(), "Try a cloud run");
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
  await page.keyboard.press("Control+Shift+n");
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
      " stages, intake priorities, all blueprint routes, rework, escalation, blocked and ship.",
  );
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
