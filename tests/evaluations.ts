import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  cpSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-evals-"));
const root = process.argv[2];
const repo = join(home, root ? "sketchcast" : "northstar");
const shots = process.env.FACTORY_SHOTS;

function project() {
  if (root) {
    const source = resolve(root);
    git(home, "clone", "--local", "--no-checkout", source, repo);
    git(
      repo,
      "remote",
      "set-url",
      "origin",
      "https://github.com/alexanderop/sketchcast.git",
    );

    for (const path of [
      ".github/factory",
      ".claude/skills",
      ".factory/pstack-84a747277b2c",
      ".factory/bench",
    ]) {
      if (existsSync(join(source, path)))
        cpSync(join(source, path), join(repo, path), { recursive: true });
    }

    return;
  }

  const folder = join(repo, "factory/benchmarks/checkout");
  cpSync("starter", join(repo, "factory"), { recursive: true });
  writeFileSync(
    join(repo, "factory/factory.yaml"),
    `schemaVersion: "0.2.0"
name: Checkout repair
repositories: []
workerDefaults:
  harness: {type: codex, model: baseline}
blueprint:
  worker: foreman
  start: {to: build}
  stages:
    build:
      worker: developer
      prompt: Update the checkout rule and verify the calculation.
      to: end
`,
  );
  writeFileSync(
    join(repo, "checkout.mjs"),
    "export const total = (price, quantity) => price;\n",
  );
  git(repo, "init", "-b", "main");
  git(repo, "add", ".");
  git(
    repo,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-m",
    "Initial checkout",
  );
  const base = git(repo, "rev-parse", "HEAD").trim();
  mkdirSync(join(folder, "tasks"), { recursive: true });
  writeFileSync(
    join(folder, "suite.yaml"),
    `name: Checkout regressions
description: Compare two implementations on the same orders before changing the project factory.
scopeMode: task
configurations:
  - name: Current
  - name: Candidate
    workers: [{worker: developer, model: candidate}]
tasks: [quantity, empty, single]
`,
  );

  for (const [id, title, prompt, criteria] of [
    [
      "quantity",
      "Multiple items",
      "Charge for every item in the cart.",
      "Three items at $24 must cost $72.",
    ],
    [
      "empty",
      "Empty cart",
      "Handle a quantity of zero.",
      "An empty cart must cost $0.",
    ],
    [
      "single",
      "Single item",
      "Preserve the single item price.",
      "A single item must cost $24.",
    ],
  ]) {
    writeFileSync(
      join(folder, "tasks", id + ".yaml"),
      `title: ${title}
prompt: ${prompt}
successCriteria: ${criteria}
x-factory-code: {base: ${base}}
`,
    );
  }

  // Move HEAD after the task snapshot. Both variants must start before this change.
  writeFileSync(join(repo, "new.txt"), "after the benchmark");
  git(repo, "add", ".");
  git(
    repo,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-m",
    "Later change",
  );
  writeFileSync(
    join(home, "codex"),
    `#!/usr/bin/env node
const fs=require('node:fs')
const input=fs.readFileSync(0,'utf8')
function answer(text){console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text}}))}
if(input.includes("Grade a coding trial")){
 if(input.includes('candidate')||input.includes('Current'))process.exit(4)
 const expected=input.includes("Three items")?72:input.includes("empty cart")?0:24
 const actual=Number(/Observed total = (\\d+)/.exec(input)?.[1])
 answer(JSON.stringify({label:expected===actual?"pass":"fail",reason:"Expected $"+expected+". The checkout returned $"+actual+"."}))
}else{
 if(fs.existsSync('new.txt')||input.includes('must cost'))process.exit(3)
 const next=process.argv.includes("candidate")
 const qty=input.includes("every item")?3:input.includes("quantity of zero")?0:1
 const expression=next?"price * (quantity || 1)":"quantity === 0 ? 0 : price"
 fs.writeFileSync("checkout.mjs","export const total = (price, quantity) => "+expression+";\\n")
 import(process.cwd()+"/checkout.mjs").then(({total})=>answer("Observed total = "+total(24,qty)+" for "+qty+" items at $24 each."))
}
`,
    { mode: 0o755 },
  );
}

project();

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
  viewport: { width: 1360, height: 900 },
  deviceScaleFactor: shots ? 2 : 1,
  colorScheme: "dark",
});

const errors: string[] = [];

page.on("pageerror", (e) => errors.push(e.message));

page.setDefaultTimeout(10000);

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();

const shot = async (name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({
    path: join(shots, name + ".png"),
    animations: "disabled",
    caret: "hide",
  });
};

try {
  const [output] = await once(server.stdout, "data");
  await page.goto(output.toString().trim().split(" ").at(-1));
  await button("Add project").first().click();
  await page.getByRole("textbox", { name: "~/Projects/my-app" }).fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  if (root) {
    await click("Enable project runner");
    await button("Disable project runner").waitFor();
  }

  await page.getByRole("textbox", { name: "Message", exact: true }).waitFor();
  await button("Pull requests").waitFor();
  await shot(root ? "workspace-sketchcast" : "workspace");
  await click("Evaluations");
  await button("New evaluation").waitFor();
  await shot(root ? "history" : "suite");
  await click("New evaluation");
  await shot(root ? "sketchcast-setup" : "setup");

  if (root) {
    await button("Run offline").scrollIntoViewIfNeeded();
    await shot("offline-confirm");
    await click("Run offline");
    await button("Cancel evaluation").waitFor();
    await shot("offline-running");
    await page
      .getByText(/Offline check · Simulated results/)
      .waitFor({ timeout: 80000 });
    assert.equal(await page.locator(".ev-cell.Simulated").count(), 6);
    await shot("offline");
  } else {
    await click("Review launch");
    await shot("confirm");
    await click("Confirm paid run");
    await button("Cancel evaluation").waitFor();
    await shot("running");
    await button("Inspect regression").waitFor({ timeout: 35000 });
    await button("Cancel evaluation").waitFor({ state: "detached" });
    assert.equal(await page.locator(".ev-cell.Passed").count(), 4);
    assert.equal(await page.locator(".ev-cell.Failed").count(), 2);
    await shot("results");
    await click("Inspect regression");
    await page.getByText("Expected $0. The checkout returned $24.").waitFor();
    await shot("regression");
    await click("Improve in Studio");
    const brief = page.getByRole("textbox", { name: "Factory brief" });
    assert.match(await brief.inputValue(), /empty cart/i);
    await shot("improve");
    await page.keyboard.press("Escape");
    await click("Evaluations");
    await click("Inspect regression");
    await click("Patch");
    await page
      .getByText(/price \* \(quantity/)
      .first()
      .waitFor();
    await page.locator(".ev-body").evaluate((n) => {
      n.scrollTop = n.scrollHeight;
    });
    await shot("patch");
    await click("Task");
    await shot("task");
    await click("Rerun task");
    await page.getByText("1 task × 2 setups × 1 repetition").waitFor();
    await shot("rerun");
    await click("Back to results");
    await click("Add task");
    await page
      .getByLabel("Task title", { exact: true })
      .fill("Checkout discounts");
    await page.getByLabel("Task slug", { exact: true }).fill("discounts");
    await page
      .getByLabel("Request for the worker")
      .fill("Apply a discount to the full cart.");
    await page
      .getByLabel("Success criteria for the judge")
      .fill("A $100 order with 10% off totals $90.");
    await shot("capture");
    await click("Save task");
    await page.getByText(/Saved the benchmark task/).waitFor();
    assert(
      readFileSync(
        join(repo, "factory/benchmarks/checkout/tasks/discounts.yaml"),
        "utf8",
      ).includes("discount"),
    );
    await click("Close evaluations");
    await click("Evaluations");
    await button("Inspect regression").waitFor();
    assert.equal(
      readFileSync(join(repo, "checkout.mjs"), "utf8"),
      "export const total = (price, quantity) => price;\n",
    );
  }

  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page
      .locator(".ev-body")
      .evaluate((n) => n.scrollWidth <= n.clientWidth),
  );
  await shot(root ? "mobile-offline" : "mobile");
  assert.deepEqual(errors, []);
  console.log(
    root ? "Sketchcast offline trials passed" : "Evaluation journey passed",
  );
} catch (e) {
  console.error(errors, (await page.locator("body").innerText()).slice(-1800));
  await shot("error");
  throw e;
} finally {
  await browser.close();
  server.kill();
  await once(server, "exit");
  rmSync(home, { recursive: true, force: true });
}
