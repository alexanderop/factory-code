import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-compact-"));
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
  String.raw`#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const fs=require("node:fs");
const assert=require("node:assert/strict");
const send=data=>console.log(JSON.stringify(data));
if(process.argv[2]==="mcp"){
  send([{name:"private.tools",enabled:true}]);
  process.exit(0);
}
const input=fs.readFileSync(0,"utf8");
const out=text=>send({type:"item.completed",item:{type:"agent_message",text}});
if(process.argv.includes("shell_tool")){
  assert(process.argv.includes("read-only"));
  assert(process.argv.includes('mcp_servers={"private.tools"={enabled=false}}'));
  assert.match(input,/First question.*Save this detail/s);
  assert.doesNotMatch(input,/\/compact|worktrees\//);
  out("Use the blue theme.");
}else{
  assert.match(input,/First question/);
  out("Save this detail "+"abc ".repeat(1200)+"End of first answer");
}
send({type:"turn.completed",usage:{input_tokens:2400,cached_input_tokens:400,output_tokens:100,model_context_window:20000,last:{inputTokens:1500}}});
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  String.raw`#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const fs=require("node:fs");
const assert=require("node:assert/strict");
const send=data=>console.log(JSON.stringify(data));
const input=fs.readFileSync(0,"utf8");
assert.doesNotMatch(input,/First question|Save this detail|End of first answer|\/compact/);
if(process.argv.includes("--strict-mcp-config")){
 assert.equal(process.argv[process.argv.indexOf("--tools")+1],"");
 assert.match(input,/Use the blue theme.*Next prompt.*Next answer/s);
 send({type:"result",result:"Keep the chosen color."});
}else{
 assert.match(input,/Use the blue theme.*Next prompt/s);
 send({type:"assistant",message:{model:"tiny",usage:{input_tokens:240,cache_read_input_tokens:200,cache_creation_input_tokens:60},content:[{type:"text",text:"Next answer"}]}});
 send({type:"result",result:"Next answer",modelUsage:{tiny:{inputTokens:4000,outputTokens:20,contextWindow:5000}}});
}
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

const context = await browser.newContext({
  viewport: { width: 1360, height: 875 },
});

const page = await context.newPage();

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
    page.getByRole("main").getByText(name, { exact: true }).first().waitFor();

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

  await chooseProvider(page, "codex");
  await message.fill("First question");
  await send();
  await button("Review turn 1").waitFor();
  await message.fill("/context");
  await click("Show conversation context");
  const dialog = page.getByRole("dialog");
  await dialog.getByText("1,500 tokens", { exact: true }).waitFor();
  await dialog.getByText("8% of window", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Review compaction" }).click();
  await click("Compact now");
  const summaries = page.getByText(/^Context compacted ·/);
  await summaries.first().click();
  await see("Use the blue theme.");
  await page.reload();
  await button("Review turn 1").waitFor();
  await chooseProvider(page, "claude-code");
  await message.fill("Next prompt");
  await send();
  await see("Next answer");
  await page.setViewportSize({ width: 390, height: 805 });
  await click("Conversation context");
  await dialog.getByText("10% of window", { exact: true }).waitFor();
  await dialog.getByText("500 tokens", { exact: true }).waitFor();
  await click("Cancel");
  await message.fill("/compact");
  await click("Review compaction");
  await click("Compact now");
  await summaries.nth(1).click();
  await see("Keep the chosen color.");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await button("Edit from here").last().click();
  await click("Revert and keep changes");
  await message.filter({ hasText: "/compact" }).waitFor();
  assert.equal(await summaries.count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "Context usage, Codex and Claude compaction, restart, mobile and rewind passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-1500));
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
