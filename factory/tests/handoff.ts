import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn, type ChildProcess } from "node:child_process";
import assert from "node:assert/strict";

const home = mkdtempSync(join(tmpdir(), "factory-code-handoff-"));

writeFileSync(
  join(home, "claude"),
  String.raw`#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const input=require("node:fs").readFileSync(0,"utf8");
const send=data=>console.log(JSON.stringify(data));
if(input.includes("Follow up with details")){
 require("node:assert/strict").match(input,/private command.*Private build output/s);
 send({type:"result",result:"Detailed history received"});
}else{
 send({type:"assistant",message:{content:[{type:"tool_use",id:"a",name:"Bash",input:{command:"private command"}}]}});
 send({type:"user",message:{content:[{type:"tool_result",tool_use_id:"a",content:"Private build output"}]}});
 send({type:"result",result:"Earlier reply starts "+"content ".repeat(2500)+"Missing middle recovered "+"other ".repeat(3300)+"Final words"});
}
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "codex"),
  String.raw`#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict");
const fs=require("node:fs");
const home=process.env.FACTORY_CODE_HOME;
const fallback=fs.existsSync(home+"/first");
const send=data=>console.log(JSON.stringify(data));
const threadId="test",turnId="active";
let imported=false;
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const {id,method,params}=JSON.parse(line);
 if(method==="initialize")send({id,result:{userAgent:"test/0.177.1"}});
 if(method==="thread/start")send({id,result:{thread:{id:threadId}}});
 if(method==="thread/inject_items"){
  assert.equal(imported,false);
  assert.equal(params.threadId,threadId);
  imported=true;
  const text=JSON.stringify(params.items);
  assert.ok(Buffer.byteLength(text)<4096);
  assert.match(text,/First request/);
  if(fallback){
    send({id,error:{code:-32601,message:"Not available"}});
    return;
  }
  assert.deepEqual(params.items.map(i=>i.role),["user","assistant","assistant"]);
  assert.match(text,/Final words/);
  assert.doesNotMatch(text,/private command|Private build output|Missing middle recovered|Second request/);
  send({id,result:{}});
 }
 if(method==="turn/start"){
  assert(imported);
  fs.appendFileSync(home+"/starts","x");
  const input=params.input[0].text;
  if(fallback){
    assert.match(input,/First request.*Detailed history received.*Use fallback/s);
  }else{
    assert.match(input,/Second request/);
    assert.doesNotMatch(input,/First request|Missing middle recovered|Final words/);
    const thread=/read_thread with id ([\w-]+)/.exec(input)[1];
    require("node:child_process").execFileSync(process.execPath,[process.env.HISTORY_CLIENT,"history",...process.argv],{env:{...process.env,HISTORY_ID:thread}});
    fs.writeFileSync(home+"/first","ok");
  }
  send({id,result:{turn:{id:turnId,status:"inProgress"}}});
  send({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",id:"a",text:fallback?"Fallback confirmed":"Retrieved earlier reply"}}});
  send({method:"turn/completed",params:{threadId,turn:{id:turnId,status:"completed"}}});
 }
});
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
      FACTORY_CODE_TOOL_DETAILS: "1",
      FACTORY_CODE_CONTEXT_HANDOFF_TOKEN_CAP: "1024",
      HISTORY_CLIENT: join(import.meta.dirname, "context-client.ts"),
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
  await page.keyboard.press("Control+Alt+n");
  await send("claude-code", "First request");
  await page
    .getByText(/Final words$/)
    .first()
    .waitFor();
  await send("codex", "Second request");
  await see("Retrieved earlier reply");
  await page
    .getByText("History · 3 of 3 items · 1 shortened", { exact: true })
    .click();
  await see("Earlier turns sent as Codex messages");
  await see(
    "The agent could retrieve omitted content from this conversation with read_thread.",
  );

  const receipt = page
    .locator("details")
    .filter({ hasText: "Earlier turns sent as Codex messages" });

  await receipt.scrollIntoViewIfNeeded();

  if (process.env.HANDOFF_SHOTS)
    await page.screenshot({ path: "/tmp/fc-history-wide.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await receipt.scrollIntoViewIfNeeded();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );

  if (process.env.HANDOFF_SHOTS)
    await page.screenshot({ path: "/tmp/fc-history-phone.png" });
  await page.setViewportSize({ width: 1250, height: 840 });
  await close();
  await start();
  await see("Retrieved earlier reply");
  await click("Settings");
  await click("Threads");

  const details = page.getByRole("switch", {
    name: "Include tool details in follow-ups",
  });

  assert(!(await details.isChecked()));
  await details.click();
  await click("Save thread settings");
  await click("Close");
  await send("claude-code", "Follow up with details");
  await see("Detailed history received");
  await send("codex", "Use fallback");
  await see("Fallback confirmed");
  await page
    .getByText(/^History · /)
    .last()
    .click();
  await page
    .getByText("History included as attributed text", { exact: true })
    .last()
    .waitFor();
  assert.equal(readFileSync(join(home, "starts"), "utf8"), "xx");
  assert.deepEqual(errors, []);
  console.log(
    "Budgeted history, cross-provider messages, scoped MCP recovery, tool detail preferences, restart and single-turn fallback passed.",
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
