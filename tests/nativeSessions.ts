import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { factoryClient } from "../shared/client.ts";
import { Action } from "../shared/contracts.ts";
import { DailyChange } from "../shared/daily.ts";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn, type ChildProcess } from "node:child_process";
import assert from "node:assert/strict";

const home = mkdtempSync(join(tmpdir(), "factory-code-native-"));

writeFileSync(
  join(home, "codex"),
  String.raw`#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict"),fs=require("node:fs");
const path=process.env.FACTORY_CODE_HOME+"/codex-id";
const send=data=>console.log(JSON.stringify(data));
let threadId, resume=false,history="";
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params}=JSON.parse(line);
  if(method==="initialize")send({id,result:{userAgent:"fake/1.0"}});
  if(method==="thread/start"){
    assert.equal(params.ephemeral,false);
    threadId=crypto.randomUUID();
    fs.writeFileSync(path,threadId);
    send({id,result:{thread:{id:threadId}}});
  }
  if(method==="thread/resume"){
    resume=true;
    threadId=params.threadId;
    if(!fs.existsSync(path))return send({id,error:{message:"no rollout found for thread id "+threadId}});
    assert.equal(threadId,fs.readFileSync(path,"utf8"));
    send({id,result:{thread:{id:threadId}}});
    send({method:"thread/tokenUsage/updated",params:{threadId,turnId:"previous",tokenUsage:{total:{inputTokens:150,cachedInputTokens:20,outputTokens:24,reasoningOutputTokens:6}}}});
  }
  if(method==="thread/compact/start"){
    assert(resume)
    assert.equal(params.threadId,threadId)
    send({id,result:{}})
    send({method:"turn/started",params:{threadId,turn:{id:"compact",status:"inProgress"}}})
    send({method:"turn/completed",params:{threadId,turn:{id:"compact",status:"completed"}}})
  }
  if(method==="thread/inject_items"){
    assert(!resume);
    history=JSON.stringify(params.items);
    send({id,result:{}});
  }
  if(method==="turn/start"){
    const input=params.input[0].text;
    let text="First saved response";
    if(resume){
      assert.match(input,/Continue using Codex/);
      assert.doesNotMatch(input,/First saved response|Initial context/);
      text="Codex continued";
    }else if(input.includes("Handle missing Codex")){
      assert.match(history,/First saved response.*Codex continued/);
      text="Restored missing Codex";
    }else assert.match(input,/Initial context/);
    const turnId="current";
    const event=(method,values)=>send({method,params:{threadId,turnId,...values}});
    send({id,result:{turn:{id:turnId,status:"inProgress"}}});
    event("thread/tokenUsage/updated",{tokenUsage:{total:resume?{inputTokens:200,cachedInputTokens:25,outputTokens:40,reasoningOutputTokens:10}:{inputTokens:150,cachedInputTokens:20,outputTokens:24,reasoningOutputTokens:6}}});
    event("item/completed",{item:{type:"agentMessage",id:"a",text}});
    event("turn/completed",{turn:{id:turnId,status:"completed"}});
  }
});
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  String.raw`#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict"),fs=require("node:fs");
const path=process.env.FACTORY_CODE_HOME+"/claude-id";
const input=fs.readFileSync(0,"utf8");
const resume=process.argv.includes("--resume");
const session_id=process.argv[process.argv.indexOf(resume?"--resume":"--session-id")+1];
const send=data=>console.log(JSON.stringify({...data,session_id}));
if(process.argv.includes("--no-session-persistence")){
  assert.match(input,/After clear.*Ordinary request/s);
  send({type:"result",result:"Portable reply"});
  process.exit(0);
}
if(resume && !fs.existsSync(path)){
  send({type:"result",subtype:"error_during_execution",errors:["No conversation found with session ID: "+session_id],usage:{input_tokens:0,output_tokens:0}});
  process.exit(1);
}
if(resume)assert.equal(session_id,fs.readFileSync(path,"utf8"));
else fs.writeFileSync(path,session_id);
send({type:"system",subtype:"init",session_id});
if(input==="/compact"){
 assert(resume)
 send({type:"system",subtype:"compact_boundary",session_id})
 process.exit(0)
}
let result;
if(resume){
  assert.match(input,/Continue using Claude/);
  assert.doesNotMatch(input,/Switch to Claude|Restored missing Codex/);
  result="Claude continued";
}else if(input.includes("Handle missing Claude")){
  assert.match(input,/Restored missing Codex.*Claude continued/s);
  result="Restored missing Claude";
}else if(input.includes("Reload tools")){
  assert.match(input,/Clean request.*After clear.*Reload tools/s);
  result="Tools reloaded";
}else if(input.includes("Clean request")){
  assert.doesNotMatch(input,/Restored missing|Switch to Claude|Initial context/);
  result="After clear";
}else{
  assert.match(input,/Restored missing Codex.*Switch to Claude/s);
  result="Claude received prior history";
}
send({type:"result",subtype:"success",result,modelUsage:{test:{inputTokens:resume?125:100,outputTokens:resume?30:20,costUSD:resume?0.75:0.5}}});
`,
  { mode: 0o755 },
);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1250, height: 840 } });

await traceJourney(page);

page.setDefaultTimeout(9500);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

let server: ChildProcess | undefined;

async function close() {
  if (server && server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
}

async function start() {
  const child = spawn(process.execPath, ["server/main.ts"], {
    env: {
      ...process.env,
      PATH: home + ":" + process.env.PATH,
      FACTORY_CODE_HOME: home,
      FACTORY_CODE_PORT: "0",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });

  server = child;
  const [line] = await once(child.stdout, "data");
  await page.goto(line.toString().trim().split(" ").at(-1));
}

const click = (name: string) =>
  page.getByRole("button", { name, exact: true }).click();

const see = (text: string) =>
  page.getByText(text, { exact: true }).first().waitFor();

const send = async (provider: string, task: string) => {
  await chooseProvider(page, provider);
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(task);
  await click("Send request");
};

try {
  await start();
  await click("Settings");
  await click("Providers");
  await click("Models");
  const toggle = page.getByRole("switch", { name: "Keep native sessions" });
  assert.equal(await toggle.isChecked(), false);
  await toggle.click();
  await page
    .getByRole("switch", {
      name: "Keep native sessions",
      checked: true,
      disabled: false,
    })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Alt+n");
  await send("codex", "Initial context");
  await see("First saved response");
  await see("Provider session · started");
  await close();
  await start();
  await see("First saved response");
  await click("Settings");
  await click("Maintenance");
  await click("Prefer native compaction");
  await click("Save maintenance");
  await page
    .getByRole("button", { name: "Save maintenance", disabled: false })
    .waitFor();
  await page.keyboard.press("Escape");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("/compact");
  await click("Review compaction");
  await click("Compact now");
  await see("Provider compacted the saved session.");
  const api = factoryClient(new URL(page.url()).origin);
  const state = await api.state();
  const prior = state.runs.find((r) => r.nativeSession?.provider === "codex")!;
  assert(prior);

  const scheduled = await api.act(
    Action.cases.Daily.make({
      revision: state.daily!.revision,
      change: DailyChange.cases.Schedule.make({
        id: "",
        project: prior.project,
        thread: prior.id,
        name: "Resume Codex",
        provider: "codex",
        model: "",
        prompt: "Continue using Codex",
        minutes: 0,
        next: Date.now() + 3600000,
      }),
    }),
  );

  const config = scheduled.state.daily!;

  const started = await api.act(
    Action.cases.Daily.make({
      revision: config.revision,
      change: DailyChange.cases.Job.make({ id: config.jobs[0].id, op: "run" }),
    }),
  );

  assert.equal(
    started.id,
    prior.id,
    started.state.daily!.jobs[0].history[0].error,
  );
  await see("Codex continued");
  await page
    .getByText("Provider session · resumed", { exact: true })
    .first()
    .click();
  await see(
    "The agent reopened the same conversation. Factory Code sent this request without repeating earlier messages.",
  );
  rmSync(join(home, "codex-id"));
  await send("codex", "Handle missing Codex");
  await see("Restored missing Codex");
  await see("Provider session · recovered");
  await send("claude-code", "Switch to Claude");
  await see("Claude received prior history");
  await close();
  await start();
  await see("Claude received prior history");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("/compact");
  await click("Review compaction");
  await click("Compact now");
  await page
    .getByText("Provider compacted the saved session.", { exact: true })
    .nth(1)
    .waitFor();
  await send("claude-code", "Continue using Claude");
  await see("Claude continued");
  assert.equal(
    await page.getByText("Provider session · resumed", { exact: true }).count(),
    4,
  );
  rmSync(join(home, "claude-id"));
  await send("claude-code", "Handle missing Claude");
  await see("Restored missing Claude");
  assert.equal(
    await page
      .getByText("Provider session · recovered", { exact: true })
      .count(),
    2,
  );
  const old = readFileSync(join(home, "claude-id"), "utf8");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("/clear");
  await click("Start new session");
  await see("New session");
  await send("claude-code", "Clean request");
  await see("After clear");
  const cleared = readFileSync(join(home, "claude-id"), "utf8");
  assert.notEqual(cleared, old);
  const draft = page.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Reload tools");
  await page.keyboard.press("Control+k");
  await page
    .getByRole("textbox", { name: "Search commands and threads" })
    .fill("Restart agent session");
  await click("Restart agent session");
  await see(
    "Agent session reset. The next request will use saved conversation history.",
  );
  assert.equal(readFileSync(join(home, "claude-id"), "utf8"), cleared);
  assert.equal((await draft.innerText()).trim(), "Reload tools");
  await click("Send request");
  await see("Tools reloaded");
  assert.notEqual(readFileSync(join(home, "claude-id"), "utf8"), cleared);
  await click("Settings");
  await click("Providers");
  await click("Models");
  await toggle.click();
  await page
    .getByRole("switch", {
      name: "Keep native sessions",
      checked: false,
      disabled: false,
    })
    .waitFor();
  await page.keyboard.press("Escape");
  await send("claude-code", "Ordinary request");
  await see("Portable reply");

  const db = new DatabaseSync(join(home, "factory-code.sqlite"), {
    readOnly: true,
  });

  try {
    const rows = db
      .prepare(
        "SELECT json_extract(u.value,'$.models[0].input') AS input, json_extract(u.value,'$.models[0].output') AS output, json_extract(u.value,'$.models[0].cost') AS cost FROM runs, json_each(doc,'$.usage') u ORDER BY u.key",
      )
      .all();

    assert.deepEqual({ ...rows[1] }, { input: 45, output: 16, cost: null });
    assert.deepEqual({ ...rows[4] }, { input: 25, output: 10, cost: 0.25 });
  } finally {
    db.close();
  }

  assert.deepEqual(errors, []);
  console.log(
    "Codex and Claude native sessions, restart, isolated prompts, missing-session recovery, usage deltas, clear and opt-out passed.",
  );
} catch (error) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  throw error;
} finally {
  await browser.close();
  await close();
  rmSync(home, { recursive: true, force: true });
}
