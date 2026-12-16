import {
  chooseProvider,
  chooseEffort,
  customModel,
  selection,
} from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  existsSync,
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

const home = mkdtempSync(join(tmpdir(), "factory-code-pstack-"));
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
  join(home, "claude"),
  `#!/bin/sh
set -eu
if [ "$1" = "--help" ]; then
  echo '--model <model> Use an alias e.g. "sonnet" or "opus"'
  echo '--effort <level> (low, medium, high)'
  exit 0
fi
input=$(cat)
printf '%s\\n' "$@" >> "$FACTORY_CODE_HOME/args"
case "$input" in
  *"Evaluate the outgoing conditions for intake"*) result='[1]' ;;
  *"stage investigation · worker investigator"*) result='Read-only investigation complete' ;;
  *"stage intake · worker intake"*) result='Investigation requested' ;;
  *) result='Direct reply' ;;
esac
printf '{"type":"result","result":"%s"}\\n' "$result"
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "codex"),
  `#!/usr/bin/env node
if(process.argv[2]!=="app-server")process.exit(0);
const fs=require("node:fs");
const home=process.env.FACTORY_CODE_HOME;
const send=data=>console.log(JSON.stringify(data));
const threadId="scope",turnId="active";
const release=async name=>{
  while(!fs.existsSync(home+"/"+name))await new Promise(resolve=>setTimeout(resolve,30));
};
require("node:readline").createInterface({input:process.stdin}).on("line",async line=>{
  const {id,method,params}=JSON.parse(line);
  if(method==="initialize")send({id,result:{}});
  if(method==="thread/start")send({id,result:{thread:{id:threadId}}});
  if(method!=="turn/start")return;
  send({id,result:{turn:{id:turnId,status:"inProgress"}}});
  const input=JSON.stringify(params.input);
  const stage=input.match(/stage (\\w+) · worker/)?.[1];
  fs.appendFileSync(home+"/stages",stage+"\\n");
  function reply(text,more={}) {
    send({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",id:"a",text,...more}}});
  }
  if(stage==="intake" && input.includes("Refactor the invoice module")) reply("Refactoring requested\\nPSTACK_OUTCOME=contract");
  else if(stage==="intake") reply("New export\\nPSTACK_OUTCOME=feature");
  else if(stage==="contract"){await release("finish-contract");reply("Missing fixture\\nPSTACK_OUTCOME=missing_baseline");}
  else if(stage==="blocked"){await release("finish-blocked");reply("Restore the missing fixture");}
  else if(stage==="feature")reply("Public export\\nPSTACK_OUTCOME=public_api");
  else if(stage==="approve" && !input.includes("Round down")){
    reply("Pending input",{delivery:"async",questions:[{title:"Which currency?",options:["USD","Other"]},{title:"Include address?",options:["Yes","No"]}]});
    await release("finish-questions");
  }else if(stage==="approve") reply("Review invoice plan");
  else reply("Unexpected call "+stage);
  send({method:"turn/completed",params:{threadId,turn:{id:turnId,status:"completed"}}});
});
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

  const combo = (name: string) =>
    page.getByRole("combobox", { name, exact: true });

  const workflow = combo("Workflow");

  const next = () =>
    page
      .getByRole("complementary")
      .getByRole("button", { name: "New thread", exact: true })
      .click();

  assert.equal(await workflow.inputValue(), "direct");
  await chooseProvider(page, "claude-code");
  await customModel(page, "opus");
  await chooseEffort(page, "high");
  await workflow.selectOption("pstack");
  await button("View factory workflow").waitFor();
  assert.equal((await selection(page)).provider, "Claude Code");
  assert.equal((await selection(page)).model, "opus");
  assert.equal((await selection(page)).effort.toLowerCase(), "high");
  const pin = button("Set as project default");

  for (const width of [390, 1360]) {
    await page.setViewportSize({ width, height: 875 });
    assert.ok(
      await pin.evaluate((node) => node.scrollWidth <= node.clientWidth),
      "Project default label fits at " + width,
    );
  }

  await pin.click();
  await button("Reset project default").waitFor();

  if (process.env.FACTORY_SHOTS) {
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "pstack.png"),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "pstack-mobile.png"),
    });
    await page.setViewportSize({ width: 1360, height: 875 });
  }

  assert.equal(await combo("Playbook").count(), 0);
  await message.fill("Explain the architecture without editing.");
  await page.reload();
  await button("Reset project default").waitFor();
  assert.equal(await workflow.inputValue(), "pstack");
  assert.equal((await selection(page)).effort.toLowerCase(), "high");
  assert.equal(await combo("Playbook").count(), 0);
  await click("Send request");
  await see("Read-only investigation complete");
  assert.match(readFileSync(join(home, "args"), "utf8"), /--effort\nhigh/);
  assert(!existsSync(join(repo, "factory")));
  await next();
  assert.equal(await workflow.inputValue(), "pstack");
  await workflow.selectOption("direct");
  await chooseProvider(page, "claude-code");
  await message.fill("Use just the agent this time");
  await click("Send request");
  await see("Direct reply");
  await next();
  assert.equal(await workflow.inputValue(), "pstack");
  await click("Settings");
  await click("Providers");
  await click("Models");
  const stream = page.getByRole("switch", { name: "Stream Codex replies" });

  if (!(await stream.isChecked())) await stream.click();
  await page
    .getByRole("switch", {
      name: "Stream Codex replies",
      checked: true,
      disabled: false,
    })
    .waitFor();
  await page.keyboard.press("Escape");
  await chooseProvider(page, "codex");
  await message.fill("Add invoice export");
  await click("Send request");
  await button("Other").waitFor();
  await see("Intake chose Feature");
  await button("Continue with answers").waitFor({ state: "hidden" });
  assert.equal(await message.count(), 0);
  await page.keyboard.press("2");
  await page
    .getByRole("button", { name: "Other", exact: true, pressed: true })
    .waitFor();
  assert(
    await field("Custom answer").evaluate(
      (node) => node === document.activeElement,
    ),
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForFunction(() => {
    const input = document.querySelector('[aria-label="Custom answer"]');
    const actions = document.querySelector(".question-actions");

    return (
      input &&
      actions &&
      input === document.activeElement &&
      input.getBoundingClientRect().bottom <=
        actions.getBoundingClientRect().top
    );
  });
  await page.setViewportSize({ width: 1360, height: 875 });
  await field("Custom answer").fill("Round down");
  await click("USD");

  if (process.env.FACTORY_SHOTS)
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "answer.png"),
    });
  await click("Stop run");
  await button("Discard answers and stop").waitFor();
  await click("Next question");
  await button("Discard answers and stop").waitFor({ state: "hidden" });
  await click("No");
  await click("Write a follow-up");
  await message.fill("Keep this draft");
  writeFileSync(join(home, "finish-questions"), "");
  await see("Waiting for your decisions");
  assert.match(await message.innerText(), /Keep this draft/);

  for (const [width, height] of [
    [320, 568],
    [390, 356],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const feed = document.querySelector(".feed");
      const queue = document.querySelector('[aria-label="Queue follow-up"]');

      if (!feed || !queue || feed.clientHeight < 48) return false;
      const rect = queue.getBoundingClientRect();

      return (
        rect.top >= 0 &&
        rect.bottom <= innerHeight &&
        queue.contains(
          document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          ),
        )
      );
    });
  }

  await click("Hide follow-up");
  await button("Continue with answers").waitFor();
  await page.setViewportSize({ width: 1360, height: 875 });
  await click("Resume follow-up draft");
  assert.match(await message.innerText(), /Keep this draft/);
  await message.fill("");
  await click("Hide follow-up");
  await page.reload();
  await page
    .getByRole("button", { name: "No", exact: true, pressed: true })
    .waitFor();

  const review = page.getByText("Review answers · 2 of 2 answered", {
    exact: true,
  });

  await review.click();
  await page
    .getByRole("button", { name: /Which currency.*USD.*Round down/ })
    .waitFor();

  if (process.env.FACTORY_SHOTS)
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "review.png"),
    });
  assert.equal(await button("Approve & continue").count(), 0);
  await page.keyboard.press("Control+Alt+n");
  await message.fill("Draft for another task");
  await click("Agent activity");

  if (process.env.FACTORY_SHOTS)
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "activity.png"),
    });
  await page
    .getByRole("region", { name: "Agent activity" })
    .getByRole("button", { name: /Add invoice export.*Needs input/ })
    .click();
  await page
    .getByRole("button", { name: "No", exact: true, pressed: true })
    .waitFor();
  await click("Continue with answers");
  const approve = button("Approve & continue");
  await approve.waitFor();
  await page.getByText("Review saved decisions", { exact: true }).click();
  await page
    .locator(".approval-decisions")
    .getByText(/USD, Round down/)
    .waitFor();
  await page.getByText("Review saved decisions", { exact: true }).click();

  for (const [width, height] of [
    [1366, 800],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(
      ({ width, height }) => {
        if (innerWidth !== width || innerHeight !== height) return false;
        const choices = document.querySelectorAll(".approval .actions button");

        return (
          choices.length === 2 &&
          Array.from(choices).every((node) => {
            const r = node.getBoundingClientRect();

            return (
              r.top >= 0 &&
              r.bottom <= innerHeight &&
              node.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              )
            );
          })
        );
      },
      { width, height },
    );
    await approve.waitFor();
    await button("Reject").waitFor();

    if (process.env.FACTORY_SHOTS)
      await page.screenshot({
        path: join(process.env.FACTORY_SHOTS, "gate-" + width + ".png"),
      });
  }

  await click("Add note or follow-up");
  await field("Approval note").fill("Wait for review");
  await click("Hide composer");
  await click("Reject");
  await approve.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1360, height: 875 });
  assert.equal(await field("Custom answer").count(), 0);
  assert.equal(
    readFileSync(join(home, "stages"), "utf8"),
    "intake\nfeature\napprove\napprove\n",
  );
  await next();
  await chooseProvider(page, "codex");
  await message.fill("Refactor the invoice module");
  await click("Send request");
  await see("Intake chose Refactoring");
  await message.fill("Continue later");
  const queue = button("Queue follow-up");
  await queue.focus();
  const before = await queue.boundingBox();
  writeFileSync(join(home, "finish-contract"), "");
  await page
    .getByText(
      /Cannot pin current behavior or the change requires new behavior/,
    )
    .first()
    .waitFor();
  assert(await queue.evaluate((el) => el === document.activeElement));
  assert.deepEqual(await queue.boundingBox(), before);
  await page.keyboard.press("Enter");
  await button("Pause queue").waitFor();
  writeFileSync(join(home, "finish-blocked"), "");
  await see("Blocked · Review the report above");
  await button("Resume queue").waitFor();
  await page.reload();
  await button("Resume queue").waitFor();
  await see("Restore the missing fixture");
  await see("Intake chose Refactoring");

  if (process.env.FACTORY_SHOTS)
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "blocked.png"),
    });
  await see("Blocked · Review the report above");
  assert.equal(
    await page.getByText("Run completed", { exact: true }).count(),
    0,
  );
  assert.match(
    readFileSync(join(home, "stages"), "utf8"),
    /intake\ncontract\nblocked\n$/,
  );
  await next();
  await click("Reset project default");
  await button("Set as project default").waitFor();
  await next();
  assert.equal(await workflow.inputValue(), "direct");
  await click("Settings");
  await click("Global defaults");
  await combo("Apply global factory to").selectOption("pstack-fallback");
  await click("Save defaults");
  await next();
  assert.equal(await workflow.inputValue(), "pstack");
  await click("View factory workflow");

  if (process.env.FACTORY_SHOTS)
    await page.screenshot({
      path: join(process.env.FACTORY_SHOTS, "pstack-blueprint.png"),
    });
  await button("Customize for project").first().click();
  await click("Review changes");
  await button("Save factory").waitFor();
  assert(!existsSync(join(repo, "factory")));
  await click("Save factory");
  await page.getByText(/Factory saved/).waitFor();
  assert(existsSync(join(repo, "factory/stages/verify.md")));
  assert(existsSync(join(repo, "factory/workers/builder/worker.md")));
  await next();
  assert.equal(await workflow.inputValue(), "factory");
  assert.deepEqual(errors, []);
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
