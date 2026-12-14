import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { spawn, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { writeFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { initExample } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-environments-"));
const checkout = initExample(join(home, "host"));
const local = initExample(join(home, "desktop"));

writeFileSync(join(local, "CLAUDE.md"), "LOCAL-RULE");

writeFileSync(join(checkout, "CLAUDE.md"), "REMOTE-RULE");

const token = "fixture-only-not-a-real-credential-012345";
const bin = join(home, "bin");

mkdirSync(bin);

writeFileSync(
  join(bin, "codex"),
  `#!/usr/bin/env node
const assert=require("node:assert/strict"),fs=require("node:fs");
const dir=process.env.CODEX_HOME+"/sessions";
fs.mkdirSync(dir,{recursive:true});
const send=data=>console.log(JSON.stringify(data));
let threadId,mode,capabilities;
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const {id,method,params}=JSON.parse(line);
 if(method==="initialize"){capabilities=params.capabilities;send({id,result:{userAgent:"fake/1.0"}});}
 if(method==="thread/start"||method==="thread/resume"||method==="thread/fork"){
   threadId=method==="thread/resume"?params.threadId:crypto.randomUUID();
   if(method==="thread/fork"){
      if(params.path){assert.ok(capabilities.experimentalApi);assert.match(fs.readFileSync(params.path,"utf8"),/native-history/);}
      else assert.equal(params.lastTurnId,"first");
   }
   mode=method;
   const file=dir+"/rollout-"+threadId+".jsonl";
   if(method==="thread/resume")assert.ok(fs.existsSync(file));
   fs.writeFileSync(file,JSON.stringify({type:"session_meta",payload:{id:threadId}})+"\\n"+JSON.stringify({type:"response_item",payload:"native-history"})+"\\n");
   send({id,result:{thread:{id:threadId}}});
 }
 if(method==="turn/start"){
   const input=params.input[0].text;
   const task=input.match(/JOB-[a-z]+/g).at(-1);
   assert.ok(input.includes(process.env.TEST_LOCATION.toUpperCase()+"-RULE"));
   if(mode!=="thread/start")assert.equal(input.match(/JOB-/g).length,1);
   const turnId=task==="JOB-first"?"first":crypto.randomUUID();
   send({id,result:{turn:{id:turnId,status:"inProgress"}}});
   const event=(method,values)=>send({method,params:{threadId,turnId,...values}});
   if(task==="JOB-stop"){event("item/started",{item:{type:"commandExecution",id:"a",command:"sleep 9",status:"inProgress"}});return;}
   const text=process.env.TEST_LOCATION+" "+mode+" "+task;
   event("item/completed",{item:{type:"agentMessage",id:"a",text}});
   event("turn/completed",{turn:{id:turnId,status:"completed"}});
 }
});
`,
  { mode: 0o755 },
);

const processes: ChildProcess[] = [];

async function launch(script: string, extra: Record<string, string>) {
  const child = spawn(process.execPath, [script], {
    env: {
      ...process.env,
      ...extra,
      CODEX_HOME: join(home, extra.TEST_LOCATION + "-codex"),
      PATH: bin + ":" + process.env.PATH,
    },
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
const page = await browser.newPage({ viewport: { width: 1250, height: 850 } });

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
  const { url: host } = await launch("server/runner.ts", {
    FACTORY_CODE_RUNNER_TOKEN: token,
    FACTORY_CODE_RUNNER_PROJECTS: JSON.stringify({ demo: checkout }),
    FACTORY_CODE_RUNNER_HOME: join(home, "runner-db"),
    FACTORY_CODE_RUNNER_PORT: "0",
    TEST_LOCATION: "remote",
    FACTORY_CODE_RUNNER_TERMINAL: "1",
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
  });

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

  await page.getByRole("combobox", { name: "Workflow" }).selectOption("direct");

  const see = async (text: string) =>
    page.getByText(text, { exact: true }).first().waitFor();

  async function send(task: string, mode: string, location = "local") {
    await message.fill("JOB-" + task);
    await click("Send request");
    await click("Start run");

    if (task !== "stop")
      await see(location + " thread/" + mode + " JOB-" + task);
  }

  async function copy(destination: string) {
    await click("Conversation context");
    await page.getByText("Hand off native session", { exact: true }).click();
    await click("Copy session to " + destination);
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await see("Native session transferred. Files remain on the source host.");
  }

  await send("first", "start");
  await send("later", "resume");
  await button("Edit from here").last().click();
  await click("Revert and keep changes");
  await send("replacement", "fork");
  await click("Fork from reply 1");
  await input("New thread title").fill("Independent fork");
  await click("Create fork");
  await see("Fork starts here");
  await send("branch", "fork");
  await send("stop", "");
  await page.getByText("1 tool call", { exact: true }).first().waitFor();
  await click("Stop");
  await see("Stopped by you.");
  await send("continue", "resume");
  await copy("Studio Mac");
  await send("remote", "fork", "remote");
  await copy("Local");
  await send("back", "fork");
  assert.deepEqual(errors, []);
  console.log(
    "Native fork, rollback, interrupted resume and two-way runner handoff passed.",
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
