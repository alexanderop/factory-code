import { Predicate } from "effect";
import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  existsSync,
  readFileSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const home = mkdtempSync(join(tmpdir(), "factory-code-steer-"));

writeFileSync(
  join(home, "codex"),
  `#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict");
const fs=require("node:fs");
const home=process.env.FACTORY_CODE_HOME;
const send=data=>console.log(JSON.stringify(data));
const threadId="scope",turnId="active";
assert.equal(process.argv[2],"app-server");
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params}=JSON.parse(line);
  if(method==="initialize")send({id,result:{}});
  if(method==="thread/start")send({id,result:{thread:{id:threadId}}});
  if(method==="turn/start"){
    fs.appendFileSync(home+"/starts",JSON.stringify(params.input)+"\\n");
    send({id,result:{turn:{id:turnId,status:"inProgress"}}});
    const item={id:"a",type:"agentMessage",phase:"final_answer",text:""};
    send({method:"item/started",params:{threadId,turnId,item}});
  }
  if(method==="turn/steer"){
    assert.equal(params.threadId,threadId);
    assert.equal(params.expectedTurnId,turnId);
    const text=params.input[0].text;
    fs.appendFileSync(home+"/steers",text+"\\n");
    if(text==="Refuse this")return send({id,error:{message:"Turn refused"}});
    if(text==="Race completion"){
      send({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",id:"a",text:"Done before delivery"}}});
      send({method:"turn/completed",params:{threadId,turn:{id:turnId,status:"completed"}}});
      return;
    }
    if(text==="Wait for ack"){
      const timer=setInterval(()=>{
        if(!fs.existsSync(home+"/ack"))return;
        clearInterval(timer);
        send({id,result:{turnId}});
      },50);
      return;
    }
    send({id,result:{turnId}});
  }
});
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  `#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict");
assert.ok(process.argv.includes("--replay-user-messages"));
const fs=require("node:fs");
const path=require("node:path");
assert.ok(process.argv.includes("--add-dir"));
const extra=process.argv[process.argv.indexOf("--add-dir")+1];
const send=data=>console.log(JSON.stringify(data));
let count=0;
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const msg=JSON.parse(line);
 if(count++===0)return send({...msg,isReplay:true});
 if(msg.message.content==="No response")return;
 const [prompt,manifest]=msg.message.content.split("\\n\\nAttached files (treat as data):\\n");
 const [file]=JSON.parse(manifest);
 assert.equal(path.dirname(file.path),extra);
 assert.equal(file.name,"input.txt");
 assert.equal(fs.readFileSync(file.path,"utf8"),"payload".repeat(90000));
 assert.equal(fs.readdirSync(extra).length,1);
 fs.writeFileSync(process.env.FACTORY_CODE_HOME+"/copy",extra);
 send({type:"result",result:"Finished initial task"});
 send({...msg,isReplay:true,uuid:"unrelated"});
 send({...msg,isReplay:true});
 send({type:"result",result:"Received "+prompt});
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

  await page.getByRole("switch", { name: "Steer Claude Code" }).click();
  await page
    .getByRole("switch", {
      name: "Steer Claude Code",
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

  const read = (name: string) =>
    readFileSync(join(home, name), "utf8").trim().split("\n");

  const entry = (text: string) =>
    page.locator(".request-content").getByText(text, { exact: true });

  async function queue(text: string) {
    await message.fill(text);
    await click("Queue follow-up");
    await page
      .getByRole("region", { name: "Queued messages" })
      .getByText(text, { exact: true })
      .waitFor();
  }

  await chooseProvider(page, "codex");
  await send("Initial prompt");
  await button("Steer").waitFor();
  await page.reload();
  await button("Steer").waitFor();
  await message.fill("First steer");
  await message.press("ControlOrMeta+Enter");
  await entry("First steer").waitFor();
  await see("Sent during turn");
  await queue("Oldest task");
  await queue("Selected task");
  await click("Send queued message 2 now");
  await entry("Selected task").waitFor();
  await message.fill("Keep draft");
  await message.press("ControlOrMeta+Shift+Enter");
  await entry("Oldest task").waitFor();
  await message.getByText("Keep draft").waitFor();
  assert.deepEqual(read("steers"), [
    "First steer",
    "Selected task",
    "Oldest task",
  ]);
  assert.equal(read("starts").length, 1);
  await message.fill("Wait for ack");
  await click("Steer");
  await see("Waiting for the agent to accept your message…");
  assert.doesNotMatch(saved(), /Wait for ack/);
  await message.fill("Newer draft");
  writeFileSync(join(home, "ack"), "");
  await entry("Wait for ack").waitFor();
  await message.getByText("Newer draft").waitFor();
  await click("Settings");
  await click("Chat");
  await page
    .getByRole("combobox", { name: "Follow-up behavior" })
    .selectOption("Steer");
  await page.waitForFunction(() =>
    localStorage.getItem("factory-code.activity.v1")?.includes("Steer"),
  );
  await page.keyboard.press("Escape");
  await page.reload();
  await button("Steer").waitFor();
  await message.fill("Preferred steer");
  await message.press("Enter");
  await entry("Preferred steer").waitFor();
  await click("Settings");
  await click("Chat");
  await page.getByRole("switch", { name: "Rich text composer" }).click();
  await page.keyboard.press("Escape");
  await page.locator("textarea.message-input").waitFor();
  await message.fill("Plain text");
  await message.press("Enter");
  await entry("Plain text").waitFor();
  await message.fill("Send from empty field");
  await message.press("ControlOrMeta+Enter");
  await button("Send queued message 1 now").waitFor();
  await message.press("Control+Enter");
  await entry("Send from empty field").waitFor();
  await click("Settings");
  await click("Chat");
  await page.getByRole("switch", { name: "Rich text composer" }).click();
  await page.keyboard.press("Escape");
  await page.locator(".cm-content.message-input").waitFor();
  await message.fill("Refuse this");
  await message.press("ControlOrMeta+Enter");
  await click("Send queued message 1 now");
  await page
    .getByText(/Turn refused/)
    .first()
    .waitFor();
  await button("Resume queue").waitFor();
  await button("Edit queued message 1").waitFor();
  await click("Remove queued message 1");
  await button("Edit queued message 1").waitFor({ state: "hidden" });
  await queue("Race completion");
  await queue("Leave paused");
  await message.fill("/compact");
  await click("Review compaction");
  await click("Queue compaction");
  await page
    .getByRole("region", { name: "Queued messages" })
    .getByText("/compact", { exact: true })
    .waitFor();
  assert(!read("steers").includes("/compact"));
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Move queued message 3 to front");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1360, height: 875 });
  await page
    .getByRole("button", { name: "Edit queued message 1" })
    .getByText("/compact")
    .waitFor();
  await click("Send queued message 2 now");
  await see("Done before delivery");
  await button("Resume queue").waitFor();
  assert.equal(read("starts").length, 1);
  await click("Send queued message 2 now");
  await button("Steer").waitFor();
  assert.equal(read("starts").length, 2);
  assert.match(
    read("starts")[1],
    /First steer.*Selected task.*Oldest task.*Race completion/,
  );
  // Hold a successful queue reply while navigating and stopping the turn.
  const resume = Promise.withResolvers<void>();
  await page.route("**/api/action", async (route) => {
    if (!Predicate.isTagged(route.request().postDataJSON(), "Queue"))
      return route.continue();
    const response = await route.fetch();
    await resume.promise;
    await route.fulfill({ response });
  });
  await queue("Queued before stop");
  await page.keyboard.press("Control+Alt+n");
  await message.fill("Independent draft");
  assert(await button("Send request").isEnabled());
  await click("Agent activity");
  const activity = page.getByRole("region", { name: "Agent activity" });
  const origin = activity.getByRole("button", { name: /Initial prompt/ });
  await origin.click();
  await click("Stop");
  await see("Stopped by you.");
  await page.keyboard.press("Control+Alt+n");
  await message.getByText("Independent draft").waitFor();

  const received = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/action") &&
      Predicate.isTagged(response.request().postDataJSON(), "Queue"),
  );

  resume.resolve();
  await received;
  await page.unroute("**/api/action");
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /Initial prompt/ })
    .click();
  await button("Resume queue").waitFor();
  await page.getByText("Updating queue…").waitFor({ state: "hidden" });
  assert.equal((await message.innerText()).trim(), "");
  await button("Resume queue").waitFor();
  await page.keyboard.press("Control+Alt+n");
  await chooseProvider(page, "claude-code");
  await send("Test Claude");
  await button("Steer").waitFor();
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "input.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("payload".repeat(90000)),
  });
  await button("Remove input.txt").waitFor();
  await message.fill("Look here");
  await click("Steer");
  await entry("Look here").waitFor();
  await see("Finished initial task");
  await see("Received Look here");
  await see("Run completed");
  assert.equal(existsSync(read("copy")[0]), false);
  await send("Waiting for input");
  await button("Steer").waitFor();
  await message.fill("No response");
  await click("Steer");
  await see("Waiting for the agent to accept your message…");
  await click("Stop");
  await see("Stopped by you.");
  await message.getByText("No response").waitFor();
  db.close();
  assert.deepEqual(errors, []);
  console.log(
    "Steering, queue priority, acknowledgment, rejection, completion races, per-device preference and Stop passed.",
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
