import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const home = mkdtempSync(join(tmpdir(), "factory-code-stream-"));

writeFileSync(
  join(home, "codex"),
  `#!/usr/bin/env node
if(process.argv[2]==="debug"){
 console.log(JSON.stringify({models:[{slug:"test-fast",visibility:"list",supported_reasoning_levels:[],service_tiers:[{id:"priority"}]}]}));
 process.exit(0);
}
if(process.argv[2]==="--help")process.exit(0);
const assert=require("node:assert/strict");
const fs=require("node:fs");
const home=process.env.FACTORY_CODE_HOME;
assert.equal(process.argv[2],"app-server");
assert.ok(process.argv.some(arg=>arg.startsWith("mcp_servers.factory_code.")));
const send=data=>console.log(JSON.stringify(data));
const threadId="t", turnId="r";
const notify=(method,payload)=>send({method,params:{threadId,turnId,...payload}});
const reply=(item,delta)=> {
  notify("item/started",{item});
  notify("item/agentMessage/delta",{itemId:item.id,delta:"wrong thread",threadId:"foreign"});
  notify("item/agentMessage/delta",{itemId:"unrecognized",delta:"private"});
  notify("item/agentMessage/delta",{itemId:item.id,delta});
};
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params,error}=JSON.parse(line);
  if(method==="initialize")send({id,result:{userAgent:"fixture"}});
  if(method==="thread/start"){
    assert.equal(params.cwd,process.cwd());
    assert.equal(params.ephemeral,true);
    assert.equal(params.sandbox,"workspace-write");
    assert.equal(params.approvalPolicy,"never");
    assert.ok(params.developerInstructions);
    send({id,result:{thread:{id:threadId},model:"fixture"}});
  }
  if(method==="turn/start"){
    assert.equal(params.threadId,threadId);
    const task=params.input[0].text;
    if(!task.includes("Concurrent question"))assert.equal(params.serviceTier, task.includes("Force failure")?"default":"priority");
    const side=task.includes("Concurrent question");
    const fail=task.includes("Force failure");
    const name=side?"Side":fail?"Error":"Main";
    send({id,result:{turn:{id:turnId,status:"inProgress"}}});
    send({id:"permission",method:"item/commandExecution/requestApproval",params:{}});
    const tool={id:"shell",type:"commandExecution",command:"pwd"};
    notify("item/started",{item:tool});
    notify("item/completed",{item:{...tool,exitCode:0,aggregatedOutput:"demo"}});
    const item={id:"a",type:"agentMessage",phase:"final_answer",text:""};
    notify("thread/tokenUsage/updated",{tokenUsage:{last:{inputTokens:80},modelContextWindow:200,total:{inputTokens:110,cachedInputTokens:10,outputTokens:20,reasoningOutputTokens:5}}});
    reply(item,"**"+name+"** partial");
    let chunk=0;
    const timer=setInterval(()=>{
      if(name==="Main" && fs.existsSync(home+"/release-chunk-"+(chunk+1))){
        chunk++;
        const delta="\\n\\n"+("Streaming paragraph.\\n\\n").repeat(35)+"Chunk "+chunk;
        notify("item/agentMessage/delta",{itemId:item.id,delta});
      }
      if(!fs.existsSync(home+"/release-"+name))return;
      clearInterval(timer);
      if(!fail){
        notify("item/completed",{item:{...item,text:name+" complete"}});
        notify("thread/tokenUsage/updated",{tokenUsage:{total:{inputTokens:110,cachedInputTokens:10,outputTokens:20,reasoningOutputTokens:5}}});
      }
      notify("turn/completed",{turn:{id:turnId,status:fail?"failed":"completed",error:fail?{message:"Fixture disconnected"}:null}});
    },40);
  }
  if(id==="permission"&&error)fs.writeFileSync(home+"/denied","yes");
});
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
set -eu
cat > "$FACTORY_CODE_HOME/input"
echo "$@" > "$FACTORY_CODE_HOME/args"
echo '{"type":"stream_event","event":{"type":"message_start","message":{"model":"demo-claude","usage":{"input_tokens":34,"cache_read_input_tokens":9}}}}'
echo '{"type":"stream_event","event":{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}}'
echo '{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Claude pending"}}}'
while [ ! -f "$FACTORY_CODE_HOME/release-Claude" ]; do sleep 0.1; done
echo '{"type":"result","result":"Claude complete"}'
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

  const send = async (task: string) => {
    await message.fill(task);
    await click("Send request");
  };

  const db = new DatabaseSync(join(home, "factory-code.sqlite"), {
    readOnly: true,
  });

  const saved = () =>
    JSON.stringify(db.prepare("SELECT doc FROM events").all());

  const release = (name: string) =>
    writeFileSync(join(home, "release-" + name), "");

  await click("Choose models");
  await click("Codex");
  await click("Codex · test-fast");
  await click("Fast mode");
  await click("Done");
  await send("Stream some text");
  const partial = page.getByText("Main partial", { exact: true });
  await partial.waitFor();
  assert.equal(await partial.getByRole("strong").innerText(), "Main");
  assert.doesNotMatch(saved(), /partial|wrong thread|private/);
  assert.equal(readFileSync(join(home, "denied"), "utf8"), "yes");
  await page.reload();
  await partial.waitFor();
  await click("Conversation context");
  await see("40% of window");
  await see("80 tokens");
  await page.keyboard.press("Escape");
  await message.fill("/side Concurrent question");
  await click("Ask in side chat");
  await click("Send question");
  const panel = page.getByRole("complementary", { name: "Side chat" });
  await panel.getByText("Side partial", { exact: true }).waitFor();
  assert.equal(await partial.count(), 1);
  release("Side");
  await panel.getByText("Side complete", { exact: true }).waitFor();
  await click("Close side chat");
  await partial.waitFor();
  const feed = page.locator(".feed");
  const jump = button("Scroll to end");

  const atEnd = () =>
    page.waitForFunction(() => {
      const node = document.querySelector(".feed");

      return (
        node &&
        node.scrollTop > 0 &&
        node.scrollHeight - node.clientHeight - node.scrollTop < 2
      );
    });

  release("chunk-1");
  await see("Chunk 1");
  await atEnd();
  await feed.evaluate((node) => {
    node.scrollTop = 100;
  });
  await jump.waitFor();
  release("chunk-2");
  await see("Chunk 2");
  await jump.click({ trial: true });
  assert.equal(await feed.evaluate((node) => node.scrollTop), 100);
  await jump.click();
  await atEnd();
  release("chunk-3");
  await see("Chunk 3");
  await atEnd();
  await jump.waitFor({ state: "hidden" });

  release("Main");
  await see("Main complete");
  await see("Run completed");
  await click("Conversation context");
  await see("40% of window");
  await page.keyboard.press("Escape");
  assert.equal(await partial.count(), 0);
  assert.equal(saved().split("Main complete").length, 2);
  assert.doesNotMatch(saved(), /partial/);
  await click("Choose models");
  await page.getByRole("button", { name: "Fast mode", pressed: true }).click();
  await click("Done");
  await send("Force failure");
  await see("Error partial");
  release("Error");
  await see("Incomplete reply");
  await page
    .getByText(/Fixture disconnected/)
    .first()
    .waitFor();
  assert.match(saved(), /Error.*partial/);
  await chooseProvider(page, "claude-code");
  await send("Stop this one");
  await see("Claude pending");
  await click("Conversation context");
  await see("43 tokens");
  await page.keyboard.press("Escape");
  assert.match(
    readFileSync(join(home, "args"), "utf8"),
    /--include-partial-messages/,
  );
  assert.match(
    readFileSync(join(home, "input"), "utf8"),
    /Incomplete reply \(interrupted, unverified\).*Error.*partial/,
  );
  await click("Stop");
  await see("Stopped by you.");
  await page.reload();
  await see("Claude pending");
  assert.equal(
    await page.getByText("Incomplete reply", { exact: true }).count(),
    2,
  );
  assert.equal(saved().split("Claude pending").length, 2);
  await send("Start again");
  await page.getByText("Responding", { exact: true }).waitFor();
  release("Claude");
  await see("Claude complete");
  assert.equal(saved().split("Claude pending").length, 2);
  assert.equal(await page.getByText("Responding", { exact: true }).count(), 0);
  db.close();
  assert.deepEqual(errors, []);
  console.log(
    "Codex and Claude reply streaming, reconnect, concurrent side chat, refusal of interactive requests, failure, stop and recovery passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
