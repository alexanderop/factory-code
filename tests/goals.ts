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

const home = mkdtempSync(join(tmpdir(), "factory-code-goals-"));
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
const assert=require("node:assert/strict");
const fs=require("node:fs");
const home=process.env.FACTORY_CODE_HOME;
const send=data=>console.log(JSON.stringify(data));
if(process.argv.includes("exec")){
  fs.readFileSync(0,"utf8");
  const timer=setInterval(()=>{
    if(!fs.existsSync(home+"/finish"))return;
    clearInterval(timer);
    send({type:"item.completed",item:{type:"agent_message",text:"Separate work finished"}});
  },25);
  return;
}
const threadId="a83ddb99-c2b4-40b6-95b3-dcec14add117";
let objective="",turn="one";
const state=status=>({threadId,objective,status,tokensUsed:turn==="two"?240:100,timeUsedSeconds:3});
function event(method,params){send({method,params:{threadId,...params}})}
function end(text){
  event("item/completed",{turnId:turn,item:{type:"agentMessage",id:turn,text}});
  event("turn/completed",{turn:{id:turn,status:"completed"}});
}
const readline=require("node:readline");
readline.createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params}=JSON.parse(line);
  if(method==="initialize")send({id,result:{userAgent:"fake/1.0"}});
  if(method==="skills/list")send({id,result:{data:[{cwd:params.cwds[0],skills:[]}]}});
  if(method==="thread/start"){
    assert.equal(params.ephemeral,false);
    send({id,result:{thread:{id:threadId}}});
  }
  if(method==="thread/resume"){
    assert.equal(params.threadId,threadId);
    assert.equal(params.excludeTurns,true);
    fs.appendFileSync(home+"/resumed","1");
    send({id,result:{thread:{id:threadId}}});
  }
  if(method==="thread/inject_items")send({id,result:{}});
  if(method==="thread/goal/set"){
    if(params.objective){
      objective=params.objective;
      assert.equal(params.status,"paused");
    }
    send({id,result:{goal:state(params.status)}});
    if(params.status==="active"){
      fs.appendFileSync(home+"/starts",objective+"\n");
      if(objective==="Wait"&&!fs.existsSync(home+"/resume")||objective==="Replace me")return;
      end("First attempt");
      turn="two";
      event("turn/started",{turn:{id:turn,status:"inProgress"}});
      event("thread/goal/updated",{turnId:turn,goal:state("complete")});
      end("Finished "+objective);
    }
  }
  if(method==="turn/start"){
    assert(params.input[0].text.includes(objective));
    send({id,result:{turn:{id:turn,status:"inProgress"}}});
  }
  if(method==="thread/goal/clear")fs.writeFileSync(home+"/stopped","yes");
});
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  String.raw`#!/usr/bin/env node
const assert=require("node:assert/strict");
const send=data=>console.log(JSON.stringify(data));
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const input=JSON.parse(line);
 const [context,command]=input.message.content;
 assert.equal(command.text,"/goal Check syntax");
 send({...input,isReplay:true});
 send({type:"assistant",parent_tool_use_id:null,message:{model:"<synthetic>",content:[{type:"text",text:"Goal set: Check syntax"}]}});
 send({type:"user",isSynthetic:true,message:{content:[{type:"text",text:"Stop hook feedback:\n[Check syntax]: One file to check"}]}});
 if(context.text.includes("Now finish"))send({type:"result",subtype:"success",result:"Syntax checked"});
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

  const goal = button("Thread goal");
  const dialog = page.getByRole("dialog");
  await message.fill("/go");
  await page.getByRole("option", { name: /\/goal/ }).waitFor();
  await message.press("Tab");
  await page.keyboard.type("Wait");
  await click("Review goal");
  await dialog.getByText(/persistent provider thread/).waitFor();
  await click("Start run");
  await goal.filter({ hasText: "Active" }).waitFor();
  await goal.click();
  await dialog.getByText("100", { exact: true }).waitFor();
  await click("Pause goal");
  await goal.filter({ hasText: "Paused" }).waitFor();
  await page.reload();
  await goal.filter({ hasText: "Paused" }).waitFor();
  await message.fill("/goal");
  await message.press("Enter");
  await dialog.getByText("Wait", { exact: true }).waitFor();
  writeFileSync(join(home, "resume"), "1");
  await click("Resume goal");
  await see("Finished Wait");
  await goal.filter({ hasText: "Complete · 2 turns" }).waitFor();
  await see("Provider session · resumed");
  assert.equal(readFileSync(join(home, "resumed"), "utf8"), "1");
  await goal.click();
  await dialog.getByText("340", { exact: true }).waitFor();
  await click("Clear goal");
  await goal.waitFor({ state: "hidden" });

  await message.fill("/goal Replace me");
  await click("Review goal");
  await click("Start run");
  await goal.filter({ hasText: "Active" }).waitFor();
  await button("Steer").waitFor();
  await click("Stop");
  await goal.filter({ hasText: "Paused" }).waitFor();
  await message.fill("Separate work");
  await click("Send request");
  await click("Start run");
  await button("Stop").waitFor();
  await message.fill("/goal resume");
  await click("Goal command");
  await click("Queue resume");
  await dialog.waitFor({ state: "hidden" });
  await page
    .getByRole("region", { name: "Queued messages" })
    .getByText("Resume goal", { exact: true })
    .waitFor();
  assert.equal((await message.innerText()).trim(), "");
  writeFileSync(join(home, "finish"), "1");
  await see("Separate work finished");
  await goal.filter({ hasText: "Active" }).waitFor();
  await button("Steer").waitFor();
  await message.fill("/goal Next");
  await click("Review goal");
  await click("Interrupt and start goal");
  await see("Finished Next");
  await message.fill("/goal clear");
  await click("Goal command");
  await goal.waitFor({ state: "hidden" });

  await page
    .getByRole("combobox", { name: "Provider", exact: true })
    .selectOption("claude-code");
  await message.fill("/goal Check syntax");
  await click("Review goal");
  await click("Start run");
  await goal.filter({ hasText: "1 check" }).waitFor();
  await goal.click();
  await dialog.getByText("One file to check").waitFor();
  assert.equal(await button("Pause goal").count(), 0);
  await click("Done");
  await click("Stop");
  await button("Stop").waitFor({ state: "hidden" });
  await goal.filter({ hasText: "Active" }).waitFor();
  await page.setViewportSize({ width: 390, height: 840 });
  await message.fill("Now finish");
  await click("Send request");
  await dialog.getByText("Continue Claude’s active goal").waitFor();
  await click("Start run");
  await see("Syntax checked");
  await goal.filter({ hasText: "Loop ended · 3 checks" }).waitFor();
  await goal.click();
  await click("Clear goal");
  await goal.waitFor({ state: "hidden" });
  assert.deepEqual(
    readFileSync(join(home, "starts"), "utf8").trim().split("\n"),
    ["Wait", "Wait", "Replace me", "Replace me", "Next"],
  );
  assert.equal(readFileSync(join(home, "stopped"), "utf8"), "yes");
  assert.deepEqual(errors, []);
  console.log(
    "Native goals, turn continuation, pause, reload, immediate and queued resume, replacement, Claude feedback, Stop and mobile clear passed.",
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
