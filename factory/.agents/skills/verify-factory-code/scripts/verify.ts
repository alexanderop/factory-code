#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { chromium, type Page } from "playwright";
import { factoryClient } from "../../../../shared/client.ts";

const action = process.argv[2];
const commands = [
  "doctor",
  "approve",
  "reject",
  "activity",
  "studio",
  "search",
  "history",
];
if (process.argv.length !== 3 || !commands.includes(action))
  throw Error("Usage: verify.ts " + commands.join("|"));
const decision = ["approve", "reject", "activity"].includes(action);
const approve = action !== "reject";

process.chdir(resolve(import.meta.dirname, "../../../.."));
assert(existsSync("dist/index.html"), "Run pnpm build first");
const root = resolve("test-results/verify-factory-code");
mkdirSync(root, { recursive: true });
const out = mkdtempSync(join(root, action + "-"));
console.log("Evidence", out);
const home = realpathSync(mkdtempSync(join(tmpdir(), "verify-factory-code-")));
const project = join(home, "todo-app");
const manifest = join(project, "factory/factory.yaml");
const save = (name: string, value: string) =>
  writeFileSync(join(out, name), value);
const read = (file: string) => readFileSync(file, "utf8");

async function launch() {
  // The example only needs Node, Git and system utilities. Do not inherit
  // provider accounts, runner tokens, Git overrides or an inbox URL.
  symlinkSync(process.execPath, join(home, "node"));
  const child = spawn(process.execPath, ["tests/fixtureServer.ts"], {
    env: {
      HOME: home,
      PATH: home + ":/usr/bin:/bin",
      FACTORY_CODE_HOME: home,
      FACTORY_CODE_PORT: "0",
      GIT_CONFIG_NOSYSTEM: "1",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  const stop = () => {
    child.kill("SIGTERM");
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const timeout = setTimeout(stop, 30000);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      console.log(line);
      const url = /^Factory Code ready at (http:\/\/127\.0\.0\.1:\d+)$/.exec(
        line,
      )?.[1];
      if (!url) continue;
      clearTimeout(timeout);
      await drive(url);
      return;
    }
    throw Error("Fixture server exited before readiness");
  } finally {
    clearTimeout(timeout);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    stop();
    const force = setTimeout(() => child.kill("SIGKILL"), 5000);
    try {
      await closed;
    } finally {
      clearTimeout(force);
    }
    console.log("Server closed", child.pid);
  }
}

async function doctor(url: string) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), read("dist/index.html"));
  const state = await factoryClient(url).state();
  assert.equal(state.projects.length, 1);
  assert.equal(state.projects[0].path, project);
  assert(state.projects[0].example);
  assert.equal(state.runs.length, 1);
  const run = state.runs[0];
  assert.equal(run.project, state.projects[0].id);
  assert.equal(run.provider, "example");
  assert.equal(run.title, "Fix duplicate todos");
  assert(realpathSync(run.cwd).startsWith(home + sep));
  return run;
}

async function drive(url: string) {
  const initial = await doctor(url);
  assert.equal(initial.status, "waiting");
  assert.equal(initial.stage, "review");
  save(
    "doctor.json",
    JSON.stringify(
      {
        url,
        home,
        id: initial.id,
        cwd: initial.cwd,
        status: initial.status,
        stage: initial.stage,
        build: read("dist/index.html"),
      },
      null,
      2,
    ),
  );
  console.log("Doctor passed", url, initial.stage, initial.status);
  if (action === "doctor") return;

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 850 },
    });
    await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(url);
      await exercise(page);
      const run = await doctor(url);
      assert.equal(run.id, initial.id);
      save(
        "result.json",
        JSON.stringify(
          { id: run.id, status: run.status, entries: run.entries },
          null,
          2,
        ),
      );
      if (decision) {
        assert.equal(run.status, approve ? "completed" : "cancelled");
        const results = run.entries.filter(
          (e) => e.stage === "verify" && e.kind === "result",
        );
        assert.equal(results.length, approve ? 1 : 0);
        if (approve) assert.match(results[0].text, /All 3 tests passed/);
        else assert(!run.entries.some((e) => e.stage === "verify"));
        const tests = read(join(run.cwd, "src/todos.test.mjs"));
        assert.match(tests, /ignores a repeated submission/);
        save("todos.test.mjs.txt", tests);
      } else {
        assert.equal(run.status, "waiting");
        assert.deepEqual(run.entries, initial.entries);
      }
      assert.deepEqual(errors, []);
    } catch (error) {
      await capture(page, "failure").catch(console.error);
      await doctor(url).then(
        (run) => console.error("Doctor after failure", run.status),
        console.error,
      );
      throw error;
    } finally {
      await context.tracing.stop({ path: join(out, "trace.zip") });
    }
  } finally {
    await browser.close();
  }
}

async function capture(page: Page, name: string) {
  save(name + ".aria.txt", await page.locator("body").ariaSnapshot());
  await page.screenshot({ path: join(out, name + ".png") });
}

async function exercise(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = (name: string) =>
    page.getByRole("textbox", { name, exact: true });
  const press = (key: string) => page.keyboard.press(key);
  const see = (text: string) =>
    page.getByText(text, { exact: true }).first().waitFor();
  const shot = (name: string) => capture(page, name);
  const gate = button("Approve & continue");
  const palette = async (label: string) => {
    await press("Control+k");
    const query = field("Search commands and threads");
    await query.fill(label);
    await query.press("Enter");
  };
  await gate.waitFor();
  await see("Run the verification suite?");
  await shot("start");

  if (decision) {
    const draft = "Keep this draft";
    if (action === "activity") {
      await press("Control+Alt+n");
      await button("Scratch workspace").waitFor();
      await field("Message").fill(draft);
      await page.reload();
      await field("Message").getByText(draft).waitFor();
      await button("Agent activity").click();
      const task = page
        .getByRole("region", { name: "Agent activity" })
        .getByRole("button", {
          name: /Fix duplicate todos.*Needs input.*Respond/,
        });
      await task.waitFor();
      await shot("pending");
      await task.click();
      await gate.waitFor();
    }
    if (!approve) {
      await press("Control+Shift+b");
      await button("Review approval").click();
    }
    const note = approve ? "Ship the tests" : "Needs another review";
    await field("Approval note").fill(note);
    await shot("decision");
    await button(approve ? "Approve & continue" : "Reject").click();
    const answer = (approve ? "Approved" : "Rejected") + " · " + note;
    await see(approve ? "Run completed" : answer);
    await page.reload();
    await see(answer);
    await gate.waitFor({ state: "hidden" });
    if (approve) await see("All 3 tests passed.");
    await shot("reloaded");
    if (action === "activity") {
      await press("Control+Alt+n");
      await field("Message").getByText(draft).waitFor();
      await shot("draft");
      await button("Run history").click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /Fix duplicate todos/ })
        .click();
      await see("All 3 tests passed.");
      await shot("returned");
    }
    return;
  }

  if (action === "studio") {
    const original = read(manifest);
    const question = field("Approval question");
    for (const entry of [
      "panel",
      "blueprint",
      "details",
      "shortcut",
      "palette",
    ]) {
      if (entry === "panel") await button("Open Factory Studio").click();
      if (entry === "blueprint") {
        await press("Control+Shift+b");
        await button("Open Factory Studio").click();
      }
      if (entry === "details") {
        await button("Toggle thread details").click();
        await button("Edit factory").click();
      }
      if (entry === "shortcut") await press("Control+Shift+e");
      if (entry === "palette") await palette(">Edit factory");
      await question.waitFor();
      assert.equal(await question.inputValue(), "Run the verification suite?");
      await shot(entry);
      if (entry !== "palette") await button("Activity").click();
    }
    await question.fill("Ready to test?");
    await button("Review changes").click();
    await button("Save factory").waitFor();
    assert.equal(read(manifest), original);
    save("before.yaml", original);
    await shot("review");
    await button("Save factory").click();
    await page.getByText(/Factory saved/).waitFor();
    const saved = read(manifest);
    save("after.yaml", saved);
    assert.match(saved, /Ready to test\?/);
    assert.doesNotMatch(saved, /Run the verification suite\?/);
    await shot("saved");
    await page.reload();
    await gate.waitFor();
    await press("Control+Shift+e");
    await question.waitFor();
    assert.equal(await question.inputValue(), "Ready to test?");
    await shot("reopened");
    return;
  }

  const history = action === "history";
  const label = history ? "Run history" : "Search threads";
  const routes = ["button", "shortcut", "palette"];
  if (!history) routes.push("sidebar", "direct");
  for (const entry of routes) {
    await press("Control+Shift+n");
    await field("Message").waitFor();
    if (entry === "sidebar") {
      const rail = page.getByRole("combobox", { name: "Search threads" });
      await rail.fill("duplicate todos");
      const option = page.getByRole("option", { name: /Fix duplicate todos/ });
      await option.waitFor();
      await shot(entry);
      await option.click();
    } else if (entry === "direct") {
      await press("Control+k");
      const query = field("Search commands and threads");
      await query.fill("Fix duplicate todos");
      await page
        .getByRole("dialog")
        .getByText("Fix duplicate todos", { exact: true })
        .waitFor();
      await shot(entry);
      await query.press("Enter");
    } else {
      if (entry === "button") await button(history ? label : "Search").click();
      if (entry === "shortcut")
        await press(history ? "Control+Alt+h" : "Control+f");
      if (entry === "palette") await palette(">" + label);
      const query = field(
        history ? "Filter history" : "Search threads and messages",
      );
      await query.fill("unmatched-589127");
      await see(history ? "No matching runs." : "No matching threads.");
      await shot(entry + "-empty");
      await query.fill(history ? "duplicate todos" : "repeated submissions");
      const row = page
        .getByRole("dialog")
        .getByRole("button", { name: /Fix duplicate todos/ });
      await row.waitFor();
      if (!history) assert.match(await row.innerText(), /repeated submissions/);
      await shot(entry);
      await row.click();
    }
    await gate.waitFor();
    await see("Run the verification suite?");
    await shot(entry + "-opened");
  }
}

try {
  await launch();
} finally {
  rmSync(home, { recursive: true, force: true });
  assert(!existsSync(home));
  console.log("Removed", home);
}
for (const file of action === "doctor"
  ? ["doctor.json"]
  : ["doctor.json", "start.png", "start.aria.txt", "trace.zip", "result.json"])
  assert(statSync(join(out, file)).size > 0);
console.log("PASS", action, out);
