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
const vue = process.argv[2] === "--vue";
const root = vue ? process.argv[3] : process.argv[2];
const repo = join(home, vue ? "vue-core" : root ? "sketchcast" : "northstar");
const shots = process.env.FACTORY_SHOTS;

function project() {
  if (vue) {
    if (!root)
      throw Error("Provide a local vuejs/core clone with the v3.5.41 history.");
    git(
      home,
      "clone",
      "--local",
      "--no-hardlinks",
      "--no-checkout",
      resolve(root),
      repo,
    );
    git(
      repo,
      "remote",
      "set-url",
      "origin",
      "https://github.com/vuejs/core.git",
    );
    git(repo, "config", "remote.origin.promisor", "true");
    git(repo, "config", "remote.origin.partialclonefilter", "blob:none");
    git(
      repo,
      "switch",
      "--create",
      "check-examples",
      "d2c458be2542a628878cbfbdfebcb53b65d3e9f3",
    );
    cpSync("starter", join(repo, "factory"), { recursive: true });
    cpSync("examples/vue/benchmarks", join(repo, "factory", "benchmarks"), {
      recursive: true,
    });

    return;
  }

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
x-factory-code:
  base: ${base}
${id === "empty" ? "  examples: {file: checkout.mjs, export: total, cases: [{args: [24, 0], expected: 0}]}" : ""}
`,
    );
  }

  // Move HEAD after the task snapshot. Both variants must start before this change.
  writeFileSync(join(repo, "new.txt"), "after the benchmark");
  writeFileSync(
    join(repo, "checkout.mjs"),
    "export const total = (price, quantity) => price * quantity;\n",
  );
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
 // A misleading worker report must never override the independent examples.
 import(process.cwd()+"/checkout.mjs").then(({total})=>answer("Observed total = "+(next&&qty===0 ? 0 : total(24,qty))+" for "+qty+" items at $24 each."))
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

  if (root && !vue) {
    await click("Enable project runner");
    await button("Disable project runner").waitFor();
  }

  await page.getByRole("textbox", { name: "Message", exact: true }).waitFor();
  await button("Pull requests").waitFor();
  await shot(root ? "workspace-sketchcast" : "workspace");
  await click("Evaluations");
  await button("New evaluation").waitFor();
  await shot(root ? "history" : "suite");

  if (!vue) {
    await click("New evaluation");
    await shot(root ? "sketchcast-setup" : "setup");
  }

  if (vue) {
    await click("Check examples");
    await shot("review");
    await click("Run examples locally");
    await page
      .getByText("2 caught a difference", { exact: true })
      .waitFor({ timeout: 20000 });

    const multiline = page.getByRole("button", {
      name: /Multiline source ranges · Starting commit/,
    });

    await multiline.click();
    await page.getByText("Both versions pass", { exact: true }).waitFor();
    await shot("ordinary");
    await click("Edit examples");
    await click("Add example");
    await page
      .getByLabel("Arguments (JSON array) 2", { exact: true })
      .fill(JSON.stringify(["one\ntwo", 5, 1]));
    await page
      .getByLabel("Expected result (JSON) 2", { exact: true })
      .fill('""');
    await shot("edit");
    await click("Save examples");
    await page.getByText(/Examples saved/).waitFor();
    await click("Run examples locally");
    await page
      .getByText("3 caught a difference", { exact: true })
      .waitFor({ timeout: 20000 });
    await multiline.click();
    await page.getByText("Caught the original behavior").waitFor();
    assert.equal(await page.locator(".ev-cell.Passed").count(), 3);
    assert.equal(await page.locator(".ev-cell.Failed").count(), 3);
    await shot("improved");

    if (process.platform === "darwin") {
      await click("New evaluation");
      await click("No internet");
      await click("0.2");
      await click("30s");
      await click("Review launch");
      await click("Run in sandbox");
      await page.getByText("Offline sandbox", { exact: true }).waitFor();
      await button("Cancel evaluation").waitFor({
        state: "detached",
        timeout: 20000,
      });
      assert.equal(await page.locator(".ev-cell.Failed").count(), 3);
      await click("Rerun task");

      for (const name of ["No internet", "No agent", "Exclude", "0.2", "30s"])
        assert.equal(await button(name).getAttribute("aria-pressed"), "true");
    }
  } else if (root) {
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
    await click("Omit");

    for (const [provider, id] of [
      ["codex", "first-model"],
      ["claude-code", "second-model"],
    ]) {
      await click(provider);
      await page.getByRole("textbox", { name: "Model ID" }).fill(id);
      await click("Add model");
      const label = provider + " / " + id;
      assert.equal(await button(label).getAttribute("aria-pressed"), "true");
      await click("Remove " + label);
    }

    await click("Review launch");
    await shot("confirm");
    await click("Confirm paid run");
    await button("Cancel evaluation").waitFor();
    await shot("running");
    await click("Close evaluations");
    await click("Agent activity");
    await page
      .getByRole("region", { name: "Agent activity" })
      .getByRole("button", { name: /of 6 trials.*Checkout regressions/ })
      .click();
    await button("Inspect regression").waitFor({ timeout: 35000 });
    await button("Cancel evaluation").waitFor({ state: "detached" });
    assert.equal(await page.locator(".ev-cell.Passed").count(), 4);
    assert.equal(await page.locator(".ev-cell.Failed").count(), 2);
    await shot("results");
    await click("Inspect regression");
    await page.getByText("Received 24", { exact: true }).waitFor();
    await page.getByText(/Judge skipped/).waitFor();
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
    assert.equal(await button("Omit").getAttribute("aria-pressed"), "true");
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
    await click("Add example");
    await page.getByLabel("Module path").fill("checkout.mjs");
    await page.getByLabel("Exported function").fill("total");
    await page
      .getByLabel("Arguments (JSON array) 1", { exact: true })
      .fill("[100,1]");
    await page
      .getByLabel("Expected result (JSON) 1", { exact: true })
      .fill("100");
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
    await click("Check examples");
    await click("Run examples locally");
    await page.getByText("Caught the original behavior").waitFor();
    await page
      .getByRole("button", { name: /Checkout discounts · Starting commit/ })
      .click();
    await page.getByText("Same starting and ending commit").waitFor();
    await click("Edit examples");
    await click("Add example");
    await page
      .getByLabel("Arguments (JSON array) 2", { exact: true })
      .fill("[100,1]");
    await page
      .getByLabel("Expected result (JSON) 2", { exact: true })
      .fill("100");
    assert(await button("Save examples").isDisabled());
    await page
      .getByLabel("Arguments (JSON array) 2", { exact: true })
      .fill("[50,2]");
    await click("Save examples");
    await page.getByText(/Examples saved/).waitFor();
    await click("Run examples locally");
    await page.getByText("Caught the original behavior").waitFor();
    await page
      .getByRole("button", { name: /Checkout discounts · Starting commit/ })
      .click();
    await page
      .getByText("2 of 2 examples matched.", { exact: true })
      .first()
      .waitFor();

    if (process.platform === "darwin") {
      await click("New evaluation");
      await click("No internet");
      await click("Review launch");
      await click("Run in sandbox");
      await page
        .getByText(/Already passes without an agent · Checkout discounts/)
        .waitFor();
      await button("Cancel evaluation").waitFor({ state: "detached" });
    }

    // Compare explicit model IDs on one task through the scripted provider.
    await click("New evaluation");

    for (const label of [
      "Current",
      "Candidate",
      "Multiple items",
      "Single item",
      "Checkout discounts",
    ])
      await click(label);
    await click("codex");

    for (const model of ["baseline", "candidate"]) {
      await page.getByRole("textbox", { name: "Model ID" }).fill(model);
      await click("Add model");
    }

    await click("Review launch");
    await click("Confirm paid run");
    await button("Inspect regression").waitFor({ timeout: 20000 });
    await button("Cancel evaluation").waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "Empty cart · codex / baseline · Passed" })
      .waitFor();
    await page
      .getByRole("button", { name: "Empty cart · codex / candidate · Failed" })
      .waitFor();
    await click("Rerun task");

    for (const model of ["baseline", "candidate"])
      assert.equal(
        await button("codex / " + model).getAttribute("aria-pressed"),
        "true",
      );
    await click("Back to results");
    assert.equal(
      readFileSync(join(repo, "checkout.mjs"), "utf8"),
      "export const total = (price, quantity) => price * quantity;\n",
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
    vue
      ? "Vue calibration and example refinement passed"
      : root
        ? "Sketchcast offline trials passed"
        : "Evaluation journey passed",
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
