import { readPrompt } from "./rich-composer.ts";
import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { factoryClient } from "../shared/client.ts";
import { Action } from "../shared/contracts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const home = mkdtempSync(join(tmpdir(), "factory-code-permissions-"));

writeFileSync(
  join(home, "codex"),
  `#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict");
const fs=require("node:fs");
const home=process.env.FACTORY_CODE_HOME;
let policy;
const send=data=>console.log(JSON.stringify(data));
const threadId="scope",turnId="active";
assert.equal(process.argv[2],"app-server");
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params,result}=JSON.parse(line);
  const meta={threadId,turnId,itemId:"x"};
  function finish(text){
    send({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",id:"a",text}}});
    send({method:"turn/completed",params:{threadId,turn:{id:turnId,status:"completed"}}});
  }
  if(method==="initialize")send({id,result:{}});
  if(method==="thread/start"){
    policy=params;
    const type={"read-only":"readOnly","workspace-write":"workspaceWrite","danger-full-access":"dangerFullAccess"}[policy.sandbox];
    send({id,result:{thread:{id:threadId},sandbox:{type},approvalPolicy:policy.approvalPolicy,approvalsReviewer:policy.approvalsReviewer}});
  }
  if(method==="turn/start"){
    send({id,result:{turn:{id:turnId,status:"inProgress"}}});
    if(policy.sandbox==="danger-full-access"){
      assert.equal(policy.approvalPolicy,"never");
      finish("Full access requested");
      return;
    }
    if(policy.approvalsReviewer==="auto_review"){
      assert.equal(policy.sandbox,"workspace-write");
      assert.equal(policy.approvalPolicy,"on-request");
      finish("Automatic review requested");
      return;
    }
    assert.equal(policy.approvalPolicy,"untrusted");
    assert.equal(policy.sandbox,"read-only");
    assert.equal(policy.approvalsReviewer,"user");
    send({id:"cmd",method:"item/commandExecution/requestApproval",params:{...meta,reason:"Run local checks",command:"pnpm test",cwd:process.cwd()}});
    send({method:"item/started",params:{threadId,turnId,item:{type:"fileChange",id:"f",changes:[{path:"file.ts",kind:{type:"add"},diff:"+const count = 1"}]}}});
    send({id:42,method:"item/fileChange/requestApproval",params:{...meta,itemId:"f"}});
  }
  if(id===42){
    assert.deepEqual(result,{decision:"decline"});
    fs.writeFileSync(home+"/declined","yes");
  }
  if(id==="cmd"){
    assert.equal(fs.readFileSync(home+"/declined","utf8"),"yes");
    assert.deepEqual(result,{decision:"acceptForSession"});
    send({id:"access",method:"item/permissions/requestApproval",params:{...meta,permissions:{network:{enabled:true},fileSystem:null}}});
  }
  if(id==="access"){
    assert.deepEqual(result,{permissions:{network:{enabled:true}},scope:"turn"});
    finish("Approvals delivered");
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
assert.ok(process.argv.includes("--permission-prompt-tool"));
assert.equal(process.argv[process.argv.indexOf("--permission-mode")+1],"acceptEdits");
const send=data=>console.log(JSON.stringify(data));
const input={command:"git status",description:"Inspect changes"};
const ask=(id)=>send({type:"control_request",request_id:id,request:{subtype:"can_use_tool",tool_name:"Bash",input,agent_id:"helper"}});
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const msg=JSON.parse(line);
  if(msg.type==="user"){
    send({...msg,isReplay:true});
    ask("first");
    return;
  }
  assert.equal(msg.type,"control_response");
  const {request_id,response}=msg.response;
  if(request_id==="first"){
    assert.deepEqual(response,{behavior:"allow",updatedInput:input});
    ask("cancelled");
    send({type:"control_cancel_request",request_id:"cancelled"});
    ask("final");
  }else{
    assert.equal(request_id,"final");
    assert.equal(response.behavior,"deny");
    send({type:"result",result:"Claude received both decisions"});
  }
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
  await factoryClient(url).act(
    Action.cases.Add.make({
      path: mkdtempSync(join(home, "project-")),
      folder: true,
    }),
  );
  await page.goto(url);

  const select = (name: string) =>
    page.getByRole("combobox", { name, exact: true });

  const approvals = page.getByRole("region", { name: "Pending approvals" });

  const send = async (task: string, mode: string) => {
    await message.fill(task);
    await button("Permissions").filter({ hasText: mode }).waitFor();
    await click("Send request");
  };

  await button("Permissions")
    .filter({ hasText: "Default permissions" })
    .waitFor();
  await page.keyboard.press("Control+k");
  const commands = field("Search commands and threads");
  await commands.fill("full access");
  await commands.press("Enter");
  await button("Full access").waitFor();
  assert.equal(
    await button("Factory default").getAttribute("aria-pressed"),
    "true",
  );
  await page.keyboard.press("Escape");
  await chooseProvider(page, "codex");
  await message.and(page.locator(":focus")).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await message.fill("First requet");
  await message.press("End");
  await message.press("ArrowLeft");
  await click("Permissions");
  assert.equal(
    await button("Factory default").getAttribute("aria-pressed"),
    "true",
  );
  const full = button("Full access");
  await full.waitFor();
  assert.ok(
    await full.evaluate((el) => {
      const rect = el.getBoundingClientRect();

      return (
        rect.top >= 0 &&
        rect.bottom <= innerHeight &&
        rect.left >= 0 &&
        rect.right <= innerWidth
      );
    }),
  );
  await page.keyboard.press("ArrowUp");
  assert.ok(await full.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("ArrowDown");
  assert.ok(
    await button("Factory default").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  await full.click();
  await button("Permissions").filter({ hasText: "Full access" }).waitFor();
  await message.and(page.locator(":focus")).waitFor();
  await page.keyboard.type("s");
  assert.equal(await readPrompt(message), "First request");
  await click("Send request");
  await see("Full access requested");
  await page.setViewportSize({ width: 1360, height: 875 });

  await page.keyboard.press("Control+,");
  await click("Threads");
  assert.equal(await select("Default permissions").inputValue(), "standard");
  await click("Use T3 Full access default");
  await click("Save thread settings");
  await page.getByRole("dialog", { name: "Settings", exact: true }).waitFor();
  await click("Threads");
  assert.equal(await select("Default permissions").inputValue(), "full");
  await click("Use Factory default");
  assert.equal(await select("Default permissions").inputValue(), "standard");
  await select("Default permissions").selectOption("supervised");
  await select("Project permissions").selectOption("auto");
  await click("Save thread settings");
  await page.getByRole("dialog", { name: "Settings", exact: true }).waitFor();
  await click("Threads");
  assert.equal(await select("Default permissions").inputValue(), "supervised");
  assert.equal(await select("Project permissions").inputValue(), "auto");
  await click("Close");
  await page.keyboard.press("Control+Alt+n");
  await chooseProvider(page, "codex");
  await page.keyboard.press("Control+Shift+a");
  assert.equal(await button("Supervised").getAttribute("aria-pressed"), "true");

  if (process.env.PERMISSION_SHOTS)
    await page.screenshot({ path: "/tmp/fc-pmode.png" });
  await click("Close");
  await send("Try permissions", "Supervised");
  await approvals.getByText("pnpm test").waitFor();
  await approvals.getByText(/const count/).waitFor();
  await page.reload();
  await approvals.getByText(/const count/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });

  if (process.env.PERMISSION_SHOTS)
    await page.screenshot({ path: "/tmp/fc-papproval.png" });

  const card = (text: string) =>
    approvals.locator(".permission-card").filter({ hasText: text });

  await card("file.ts").getByRole("button", { name: "Deny" }).click();
  await card("file.ts").waitFor({ state: "hidden" });
  await click("Allow for session");
  await approvals.getByText(/network/).waitFor();
  assert.equal(await button("Allow for session").count(), 0);
  await click("Allow request");
  await see("Approvals delivered");
  await page.setViewportSize({ width: 1360, height: 875 });
  await click("Choose models");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Permissions" })
    .click();
  await click("Auto-accept edits");
  await chooseProvider(page, "claude-code");
  await send("Review these files", "Auto-accept edits");
  await approvals.getByText(/git status/).waitFor();
  await see("Agent helper");
  assert.equal(await button("Allow for session").count(), 0);
  await click("Allow request");
  await see("Approved · Bash · agent");
  await approvals.getByText(/git status/).waitFor();
  await click("Deny");
  await see("Claude received both decisions");
  await page.reload();
  await click("Choose models");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Permissions" })
    .click();
  assert.equal(
    await button("Auto-accept edits").getAttribute("aria-pressed"),
    "true",
  );
  await click("Auto");
  await chooseProvider(page, "codex");
  await send("Auto", "Auto");
  await see("Automatic review requested");
  await click("Choose models");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Permissions" })
    .click();
  await click("Full access");
  await send("Check full access", "Full access");
  await see("Full access requested");
  await click("Permissions");
  await click("Supervised");
  await send("Stop pending", "Supervised");
  await approvals.getByText("pnpm test").waitFor();
  await click("Choose models");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Permissions" })
    .click();
  await click("Always ask");
  await see("Tool request policy · ask");
  await click("Choose models");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Permissions" })
    .click();
  await click("Auto-accept edits");
  await see("Stopped by you.");
  await approvals.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log(
    "Permission settings, Codex and Claude approvals, cancellation, reload, session and turn scopes passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-1450));
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
