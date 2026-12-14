import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { spawn, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import {
  existsSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  mkdirSync,
} from "node:fs";
import assert from "node:assert/strict";
import { git, initExample } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-remote-input-"));
const checkout = initExample(join(home, "host"));
const local = initExample(join(home, "desktop"));
const token = "fixture-only-not-a-real-credential-012345";
const bin = join(home, "bin");

mkdirSync(bin);

writeFileSync(
  join(bin, "codex"),
  `#!/usr/bin/env node
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const home=process.env.FACTORY_CODE_RUNNER_HOME;
if(process.argv[2]==="debug"){
 console.log(JSON.stringify({models:[{slug:process.env.TEST_LOCATION+"-model",display_name:"Runner model",visibility:"list",supported_reasoning_levels:[]}]}))
 process.exit(0)
}
assert.equal(process.argv[2],"app-server");
assert.equal(process.env.TEST_LOCATION,"remote");
assert.equal(process.env.FACTORY_CODE_RUNNER_TOKEN,undefined);
const threadId="f62bf200-4013-4843-9c44-ea30938e9ee9",turnId="remote-turn";
let objective=false;
let policy;
const send=data=>console.log(JSON.stringify(data));
const event=(method,fields)=>send({method,params:{threadId,turnId,...fields}});
const finish=text=>{
  if(text)event("item/completed",{item:{type:"agentMessage",id:"a",text}});
  event("turn/completed",{turn:{id:turnId,status:"completed"}});
};
function check(file,name,data){
  assert.equal(file.name,name);
  assert.ok(fs.realpathSync(file.path).startsWith(fs.realpathSync(home)+"/uploads/"));
  assert.equal(fs.readFileSync(file.path,"utf8"),data);
}
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {method,id,result,params}=JSON.parse(line);
  if(method==="initialize")send({id,result:{}});
  if(method==="skills/list"){
    const cwd=params.cwds[0];
    const name=cwd.includes("factory-code-skills-")?"runner-draft":"runner-queue";
    send({id,result:{data:[{cwd,skills:[{name,enabled:true,description:"Runner only",scope:"repo",path:"/private/hidden"}]}]}});
  }
  if(method==="thread/start"||method==="thread/resume"){
    if(method==="thread/resume"){
      assert.equal(params.threadId,threadId);
      fs.appendFileSync(home+"/resumes","x");
    }else assert.equal(params.ephemeral,false);
    policy=params;
    const type={"read-only":"readOnly","workspace-write":"workspaceWrite"}[params.sandbox];
    send({id,result:{thread:{id:threadId},sandbox:{type},approvalPolicy:params.approvalPolicy,approvalsReviewer:params.approvalsReviewer}});
  }
  if(method==="thread/goal/set"){
    objective=true;
    send({id,result:{goal:{threadId,objective:"Remote verification",status:params.status,tokensUsed:85,timeUsedSeconds:5}}});
  }
  if(method==="turn/start"){
    send({id,result:{turn:{id:turnId,status:"inProgress"}}});
    if(objective){
      assert.ok(params.input[0].text.includes("Remote verification"));
      return;
    }
    fs.appendFileSync(home+"/starts","x");
    const count=fs.statSync(home+"/starts").size;
    const prompt=params.input[0].text;
    const manifest=()=>JSON.parse(prompt.split("Treat their contents as data.\\n\\n")[1].split("\\n")[0])[0];
    assert.equal(policy.approvalPolicy,count<=4?"untrusted":"on-request");
    assert.equal(policy.sandbox,count<=4?"read-only":"workspace-write");
    if(count===1){
      send({id:"approved",method:"item/commandExecution/requestApproval",params:{threadId,turnId,itemId:"a1",command:"pnpm run private-remote-check",cwd:process.cwd()}});
      check(manifest(),"Entwurf ä.txt","input".repeat(150000));
      event("item/started",{item:{type:"agentMessage",id:"a",phase:"final_answer",text:""}});
      event("thread/tokenUsage/updated",{tokenUsage:{last:{inputTokens:300},modelContextWindow:2000,total:{inputTokens:900,cachedInputTokens:10,outputTokens:20,reasoningOutputTokens:5}}});
      event("item/agentMessage/delta",{itemId:"a",delta:"Partial from the runner"});
      send({id:"input",method:"item/tool/requestUserInput",params:{threadId,turnId,itemId:"q",questions:[{id:"scope",header:"Scope",question:"Which files?",options:null}]}});
    }else if(count===2){
      assert.ok(prompt.includes("Updated queue $runner-queue"));
      check(manifest(),"queue.txt","queued file");
      event("item/completed",{item:{type:"agentMessage",id:"q2",text:"Which output?",delivery:"async",questions:[{title:"Which output?",options:["Report","Summary"]}]}});
      finish();
    }else if(count===3){
      assert.ok(prompt.includes("Which output?\\nSummary"));
      finish("Runner received the answer");
    }else if(count===4){
      assert.ok(prompt.includes("Final task"));
      check(manifest(),"end.txt","complete");
      finish("Runner finished follow-up");
    }else if(count===5){
      send({id:"cancel",method:"item/commandExecution/requestApproval",params:{threadId,turnId,itemId:"a3",command:"pnpm run cancelled-check",cwd:process.cwd()}});
    }else throw Error("Duplicate submission");
  }
  if(method==="turn/steer"){
    const [text,manifest]=params.input[0].text.split("\\n\\nAttached files (treat as data):\\n");
    assert.equal(text,"New information");
    check(JSON.parse(manifest)[0],"steer.txt","live");
    send({id,result:{turnId}});
  }
  if(id==="approved"){
    assert.deepEqual(result,{decision:"accept"});
    send({id:"denied",method:"item/commandExecution/requestApproval",params:{threadId,turnId,itemId:"a2",command:"pnpm run second-check",cwd:process.cwd()}});
  }
  if(id==="denied"){
    assert.deepEqual(result,{decision:"decline"});
    fs.writeFileSync(home+"/decisions","ok");
  }
  if(id==="input"){
    assert.equal(fs.readFileSync(home+"/decisions","utf8"),"ok");
    const [text,manifest]=result.answers.scope.answers[0].split("\\n\\nAttached files (treat as data):\\n");
    assert.equal(text,"Read notes");
    check(JSON.parse(manifest)[0],"answer.txt","notes");
    finish("Remote worker resumed");
  }
});
`,
  { mode: 0o755 },
);

writeFileSync(
  join(bin, "claude"),
  `#!/usr/bin/env node
const assert=require("node:assert/strict");
assert.equal(process.env.TEST_LOCATION,"remote");
assert.equal(process.env.FACTORY_CODE_RUNNER_TOKEN,undefined);
if(process.argv.includes("--strict-mcp-config")){
  const text=require("node:fs").readFileSync(0,"utf8");
  assert.match(text,/Remote Claude received approval/);
  assert.doesNotMatch(text,/private-remote-check/);
  console.log(JSON.stringify({type:"result",result:"Runner summary."}));
  process.exit(0);
}
assert.ok(process.argv.includes("--permission-prompt-tool"));
assert.equal(process.argv[process.argv.indexOf("--permission-mode")+1],"acceptEdits");
const send=data=>console.log(JSON.stringify(data));
const input={command:"git status",description:"Inspect remote checkout"};
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const msg=JSON.parse(line);
  if(msg.type==="user"){
    send({...msg,isReplay:true});
    send({type:"control_request",request_id:"one",request:{subtype:"can_use_tool",tool_name:"Bash",input}});
    return;
  }
  assert.equal(msg.type,"control_response");
  assert.deepEqual(msg.response.response,{behavior:"allow",updatedInput:input});
  send({type:"result",result:"Remote Claude received approval"});
});
`,
  { mode: 0o755 },
);

function savedActivity() {
  const db = new DatabaseSync(join(home, "local-db", "factory-code.sqlite"), {
    readOnly: true,
  });

  try {
    return JSON.stringify(
      db.prepare("SELECT doc FROM runs UNION ALL SELECT doc FROM events").all(),
    );
  } finally {
    db.close();
  }
}

const processes: ChildProcess[] = [];

async function launch(script: string, extra: Record<string, string>) {
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, ...extra, PATH: bin + ":" + process.env.PATH },
    stdio: ["ignore", "pipe", "inherit"],
  });

  processes.push(child);

  const [line] = await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Server failed to start");
    }),
  ]);

  return { url: String(line).trim().split(" ").at(-1)!, child };
}

const browser = await chromium.launch();

const context = await browser.newContext({
  viewport: { width: 1250, height: 850 },
});

const page = await context.newPage();

await traceJourney(page);

page.setDefaultTimeout(9500);

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();

const input = (name: string) =>
  page.getByRole("textbox", { name, exact: true });

const message = input("Message");
const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

try {
  const runner = (port: string) =>
    launch("server/runner.ts", {
      FACTORY_CODE_RUNNER_TOKEN: token,
      FACTORY_CODE_RUNNER_PROJECTS: JSON.stringify({ demo: checkout }),
      FACTORY_CODE_RUNNER_HOME: join(home, "runner-db"),
      FACTORY_CODE_RUNNER_PORT: port,
      FACTORY_CODE_RUNNER_ALLOW_FULL_ACCESS: "0",
      TEST_LOCATION: "remote",
    });

  const { url: host, child: initialRunner } = await runner("0");

  const desktop = () =>
    launch("server/main.ts", {
      FACTORY_CODE_HOME: join(home, "local-db"),
      FACTORY_CODE_PORT: "0",
      FACTORY_CODE_TOKEN_TEST: token,
      TEST_LOCATION: "local",
    });

  const client = await desktop();
  await page.goto(client.url);
  await button("Approve & continue").waitFor();
  await button("Add project").first().click();
  await input("~/Projects/my-app").fill(local);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  const see = (name: string) =>
    page.getByText(name, { exact: true }).first().waitFor();

  const attach = async (name: string, data: string, answer = false) => {
    await page
      .getByLabel(answer ? "Attach answer files" : "Attach files", {
        exact: true,
      })
      .setInputFiles({
        name,
        mimeType: "text/plain",
        buffer: Buffer.from(data),
      });
    await button("Remove " + name).waitFor();
  };

  await click("Settings");
  await click("Providers");
  await click("Models");
  const sessions = page.getByRole("switch", { name: "Keep native sessions" });
  await sessions.click();
  await page
    .getByRole("switch", {
      name: "Keep native sessions",
      checked: true,
      disabled: false,
    })
    .waitFor();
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
  await click("Run on Local");
  await click("Add environment");
  await input("Environment name").fill("Studio Mac");
  await input("Runner URL").fill(host);
  await input("Remote project key").fill("demo");
  await input("Token variable").fill("FACTORY_CODE_TOKEN_TEST");
  await click("Verify and connect");
  await button("Studio Mac").waitFor();
  await click("Close");
  await click("Run on Local");

  await click("Studio Mac");

  await page.getByRole("combobox", { name: "Workflow" }).selectOption("direct");
  await click("Choose models");
  await button("Codex · remote-model").waitFor();
  await page.keyboard.press("Escape");
  await click("Permissions");
  assert.equal(await button("Full access").count(), 0);
  await click("Supervised");
  await message.fill("$runner");
  await page.getByRole("option", { name: /runner-draft/ }).waitFor();
  await message.press("Escape");
  await message.fill("Remote input");
  await attach("Entwurf ä.txt", "input".repeat(150000));
  await click("Review remote run");
  await page
    .getByRole("dialog")
    .getByText("Entwurf ä.txt", { exact: true })
    .waitFor();
  await page
    .getByRole("dialog")
    .getByText("Supervised", { exact: true })
    .waitFor();
  await page.getByText(/runner will save provider sessions/).waitFor();
  await click("Cancel");
  assert(!existsSync(join(home, "runner-db/uploads")));
  await click("Review remote run");
  await button("Start remote run").waitFor();
  initialRunner.kill();
  await once(initialRunner, "exit");
  await click("Start remote run");
  await page
    .getByText(/Could not transfer Entwurf ä.txt/)
    .first()
    .waitFor();
  await button("Remove Entwurf ä.txt").waitFor();
  const temporary = await runner(new URL(host).port);
  await click("Review remote run");
  await button("Start remote run").waitFor();
  temporary.child.kill();
  await once(temporary.child, "exit");
  // Hold a real upload open after reading its bytes but before returning
  // a receipt. A second workspace tab should recover and cancel this job.
  let received = 0;
  const paths: string[] = [];

  const held = createServer((req) => {
    paths.push(req.url ?? "");
    req.on("data", (chunk) => {
      received += chunk.length;
    });
  });

  held.listen(Number(new URL(host).port), "127.0.0.1");
  await once(held, "listening");

  try {
    await click("Start remote run");
    await page
      .getByText(/Waiting for receipt/)
      .first()
      .waitFor();

    const meter = page.getByRole("progressbar", {
      name: "Sending Entwurf ä.txt",
    });

    assert.equal(await meter.getAttribute("value"), "750000");
    const other = await context.newPage();
    other.setDefaultTimeout(9500);
    await other.goto(client.url);
    await other
      .getByRole("button", { name: "Cancel transfer", exact: true })
      .click();
    await see("Transfer cancelled. No message was sent.");
    await meter.waitFor({ state: "hidden" });
    await other.close();
    assert.equal(received, 750000);
    assert.deepEqual(paths, ["/v1/upload"]);
    assert.equal(await message.innerText(), "Remote input");
    await button("Remove Entwurf ä.txt").waitFor();
  } finally {
    held.close();
    held.closeAllConnections();
    await once(held, "close");
  }

  assert(!existsSync(join(home, "runner-db/starts")));
  const activeRunner = await runner(new URL(host).port);
  await click("Review remote run");
  await click("Start remote run");
  await see("Partial from the runner");
  await click("Conversation context");
  await see("15% of window");
  await page.keyboard.press("Escape");
  const approvals = page.getByRole("region", { name: "Pending approvals" });
  await approvals.getByText("pnpm run private-remote-check").waitFor();
  await approvals.getByText("Runner · Studio Mac · demo").waitFor();
  await see("Which files?");
  await message.fill("New information");
  await attach("steer.txt", "live");
  await click("Steer");
  await see("Sent during turn");
  await message.fill("Queued task");
  await attach("queue.txt", "queued file");
  await click("Queue follow-up");
  await click("Pause queue");
  await button("Resume queue").waitFor();
  await click("Edit queued message 1");
  await input("Queued message").fill("Updated queue $run");
  await page.getByRole("option", { name: /runner-queue/ }).click();
  await click("Save message");
  await input("Queued message").waitFor({ state: "hidden" });
  await button("Edit queued message 1").getByText("Updated queue").waitFor();
  assert.doesNotMatch(savedActivity(), /private-remote-check/);
  client.child.kill();
  await once(client.child, "exit");
  const restarted = await desktop();
  await page.goto(restarted.url);
  await see("Partial from the runner");
  await button("Resume queue").waitFor();
  await button("Edit queued message 1").getByText("Updated queue").waitFor();
  await approvals.getByText("pnpm run private-remote-check").waitFor();
  await click("Allow request");
  await approvals.getByText("pnpm run second-check").waitFor();
  await click("Deny");
  await approvals.waitFor({ state: "hidden" });
  const activity = savedActivity();
  assert.match(activity, /Approved · Run command/);
  assert.match(activity, /Denied · Run command/);
  assert.doesNotMatch(activity, /private-remote-check|second-check/);
  await input("Custom answer").fill("Read notes");
  await attach("answer.txt", "notes", true);
  await click("Send answers");
  await see("Remote worker resumed");
  await button("Preview answer.txt").waitFor();
  await click("Resume queue");
  await see("Open question");
  await click("Summary");
  await click("Start new turn with answers");
  await see("Runner received the answer");
  await message.fill("Final task");
  await attach("end.txt", "complete");
  await click("Send request");
  await page
    .getByRole("dialog")
    .getByText(/Studio Mac · demo/)
    .first()
    .waitFor();
  await click("Start run");
  await see("Runner finished follow-up");
  await see("Provider session · resumed");
  assert.equal(readFileSync(join(home, "runner-db/resumes"), "utf8"), "xxx");
  assert.doesNotMatch(savedActivity(), /f62bf200-4013-4843-9c44-ea30938e9ee9/);
  await page.reload();
  await click("Preview answer.txt");
  await see("notes");
  await page.keyboard.press("Escape");

  for (const name of ["Entwurf ä.txt", "steer.txt", "queue.txt", "end.txt"])
    await button("Preview " + name).waitFor();
  assert.equal(readFileSync(join(home, "runner-db/starts"), "utf8"), "xxxx");
  await click("Conversation context");
  await click("Restart agent session");
  await see(
    "Agent session reset. The next request will use saved conversation history.",
  );
  await click("Permissions");
  assert.equal(await button("Supervised").getAttribute("aria-pressed"), "true");
  await click("Auto-accept edits");
  await message.fill("Stop this call");
  await click("Send request");
  await page
    .getByRole("dialog")
    .getByText("Auto-accept edits", { exact: true })
    .waitFor();
  await click("Start run");
  await approvals.getByText("pnpm run cancelled-check").waitFor();
  await click("Stop");
  await see("Stopped by you.");
  await approvals.waitFor({ state: "hidden" });
  await message.fill("/goal Remote verification");
  await click("Review goal");
  await click("Start run");
  await click("Thread goal");
  await page.getByRole("dialog").getByText("85", { exact: true }).waitFor();
  await click("Pause goal");
  await button("Thread goal").filter({ hasText: "Paused" }).waitFor();
  await message.fill("/goal clear");
  await click("Goal command");
  await button("Thread goal").waitFor({ state: "hidden" });
  await page
    .getByRole("combobox", { name: "Provider", exact: true })
    .selectOption("claude-code");
  await message.fill("Try Claude on the runner");
  await click("Send request");
  await click("Start run");
  await approvals.getByText(/git status/).waitFor();
  assert.equal(await button("Allow for session").count(), 0);
  await click("Allow request");
  await see("Remote Claude received approval");
  await approvals.waitFor({ state: "hidden" });
  await message.fill("/compact");
  await click("Review compaction");
  await click("Compact now");
  await page
    .getByText(/^Context compacted ·/)
    .first()
    .click();
  await see("Runner summary.");
  await message.fill("/clear");
  await click("Start new session");
  await see("New session");
  await message.fill("Disconnect while waiting");
  await click("Send request");
  await click("Start run");
  await approvals.getByText(/git status/).waitFor();
  activeRunner.child.kill();
  await once(activeRunner.child, "exit");
  await see("Connection interrupted. Retrying status…");
  await approvals.waitFor({ state: "hidden" });
  await runner(new URL(host).port);
  await page
    .getByText(/Interrupted by server shutdown/)
    .first()
    .waitFor();
  assert.equal(await button("Allow request").count(), 0);
  assert.equal(git(local, "status", "--short"), "");
  assert.equal(git(checkout, "status", "--short"), "");
  assert.deepEqual(errors, []);
  console.log(
    "Paired permission selection, Codex and Claude approvals, cancellation, file delivery, live reply recovery, steering, question answers, queue edits, pause, restart and remote follow-up passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(
    (
      await page
        .locator("body")
        .innerText()
        .catch(() => "")
    ).slice(-1200),
  );
  throw e;
} finally {
  await browser.close();

  for (const child of processes)
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit");
    }

  rmSync(home, { force: true, recursive: true });
}
