import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const home = mkdtempSync(join(tmpdir(), "factory-code-questions-"));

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
  const {id,method,params,result}=JSON.parse(line);
  function finish(text){
    if(text)send({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",id:"a",text}}});
    send({method:"turn/completed",params:{threadId,turn:{id:turnId,status:"completed"}}});
  }
  if(method==="initialize")send({id,result:{}});
  if(method==="thread/start")send({id,result:{thread:{id:threadId}}});
  if(method==="turn/start"){
    fs.appendFileSync(home+"/starts","x");
    const count=fs.statSync(home+"/starts").size;
    send({id,result:{turn:{id:turnId,status:"inProgress"}}});
    if(count===2||count===3||count===6){
      send({method:"item/completed",params:{threadId,turnId,item:{type:"agentMessage",id:"q",text:"Choose",delivery:"async",questions:[{title:"Which style?",options:["Simple","Detailed"]}]}}});
      if(count===3||count===6)finish();
    }else if(count===4){
      assert.match(params.input[0].text,/Which style[?]\\nDetailed/);
      finish("Received new turn");
    }else{
      send({id:"input",method:"item/tool/requestUserInput",params:{threadId,turnId,itemId:"i",questions:[
        {id:" branch ",header:"Branch",question:"Which branch?",options:[{label:"Main",description:"Stable"},{label:"Dev",description:"Next"}]},
        {id:"code",header:"Notes",question:"What needs changing?",options:null}
      ]}});
    }
  }
  if(id==="input"){
    assert.deepEqual(result.answers[" branch "].answers,["Dev","My unsent alternative"]);
    const [notes]=result.answers.code.answers;
    assert.ok(notes.startsWith("Review the file"));
    const [file]=JSON.parse(notes.split("Attached files (treat as data):")[1]);
    assert.equal(file.name,"spec.txt");
    assert.equal(fs.readFileSync(file.path,"utf8"),"requirements");
    finish("Received both answers");
  }
  if(method==="turn/steer"){
    assert.match(params.input[0].text,/Which style[?]\\nSimple/);
    send({id,result:{turnId}});
    setTimeout(()=>finish("Received via steer"),100);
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
const send=data=>console.log(JSON.stringify(data));
const question="What should I run?";
const ask=(id)=>send({type:"control_request",request_id:id,request:{subtype:"can_use_tool",tool_name:"AskUserQuestion",tool_use_id:"test",input:{questions:[{header:"Scope",question,multiSelect:true,options:[{label:"Lint",description:"Syntax"},{label:"Tests",description:"Regression checks"}]}]}}});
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
    assert.equal(response.behavior,"allow");
    assert.equal(response.updatedInput.answers[question],"Lint, Tests, Check docs");
    ask("second");
  }else{
    assert.equal(response.behavior,"deny");
    send({type:"result",result:"Dismissal received"});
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

  await chooseProvider(page, "codex");
  await send("Questions please");
  await see("Waiting for your answer");
  const branch = page.getByLabel("Question 1 of 2 · Branch · Which branch?");
  const answer = field("Custom answer");

  await answer.fill("My unsent alternative");
  await answer.press("1");
  assert.equal(await button("Main").getAttribute("aria-pressed"), "false");
  await answer.press("Backspace");
  await branch.click();
  await button("Dev").waitFor({ state: "hidden" });
  await branch.press("2");
  await branch.press("Enter");
  await button("Dev").waitFor();
  assert.equal(await button("Dev").getAttribute("aria-pressed"), "false");
  assert.equal(await answer.inputValue(), "My unsent alternative");
  await branch.press("ArrowDown");
  assert(await button("Main").evaluate((el) => el === document.activeElement));
  await page.keyboard.press("2");
  await page.getByRole("button", { name: "Dev", pressed: true }).waitFor();
  await click("Next question");

  const notes = page.getByLabel(
    "Question 2 of 2 · Notes · What needs changing?",
  );

  await notes.waitFor();
  assert(await notes.evaluate((el) => el === document.activeElement));
  await field("Custom answer").fill("Review the file");
  await page.getByLabel("Attach answer files", { exact: true }).setInputFiles({
    name: "spec.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("requirements"),
  });
  await button("Remove spec.txt").waitFor();
  await click("Previous question");
  await page.reload();
  await button("Dev").waitFor();
  assert.equal(await button("Dev").getAttribute("aria-pressed"), "true");

  assert.equal(
    await field("Custom answer").inputValue(),
    "My unsent alternative",
  );

  await click("Next question");
  await button("Remove spec.txt").waitFor();
  assert.equal(await field("Custom answer").inputValue(), "Review the file");
  await click("Send answers");
  await see("Received both answers");
  await see("Run completed");
  await send("Ask and continue");
  await click("Simple");
  await click("Steer with answers");
  await see("Received via steer");
  await send("Ask and finish");
  await see("Open question");
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Detailed");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await click("Start new turn with answers");
  await see("Received new turn");
  await page.setViewportSize({ width: 1360, height: 875 });
  await send("Stop while pending");
  await button("Dev").waitFor();
  await answer.fill("Keep this note after cancellation");
  await click("Stop");
  await see("Stopped by you.");
  assert.equal(await button("Dev").count(), 0);
  await page.reload();
  await see("Review unsent answers");
  await page
    .getByText(/Which branch.*Keep this note after cancellation/)
    .waitFor();
  assert.equal(await button("Send answers").count(), 0);
  await message.fill("/side Other task");
  await click("Ask in side chat");
  await click("Send question");
  const side = page.getByRole("complementary", { name: "Side chat" });
  await side.getByText("Open question", { exact: true }).waitFor();
  await field("Custom answer").fill("Unsaved side answer");
  await click("Close side chat");
  assert.equal(await field("Custom answer").count(), 0);
  await click("Thread options");
  await click("Side chats");
  await page
    .getByRole("dialog")
    .getByText("Other task", { exact: true })
    .click();
  assert.equal(
    await field("Custom answer").inputValue(),
    "Unsaved side answer",
  );
  await click("Dismiss questions");
  await click("Discard all answers");
  await side
    .getByRole("group", { name: "Agent questions" })
    .waitFor({ state: "hidden" });
  await click("Close side chat");
  await page.keyboard.press("Control+Alt+n");
  await chooseProvider(page, "claude-code");
  await send("Ask a multi-select question");
  await click("Tests");
  await page.keyboard.press("1");
  await page.keyboard.press("2");
  await page.getByRole("button", { name: "Tests", pressed: false }).waitFor();
  await page.keyboard.press("2");
  await field("Custom answer").fill("Check docs");
  await click("Send answers");
  await page.getByRole("button", { name: "Lint", pressed: false }).waitFor();
  await click("Dismiss questions");
  await see("Dismissal received");
  assert.deepEqual(errors, []);
  console.log(
    "Agent question sets, uploads, reload, live answers, new turns, Stop and dismissal passed.",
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
