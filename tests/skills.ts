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

const home = mkdtempSync(join(tmpdir(), "factory-code-skills-"));
const repo = join(home, "plain");

mkdirSync(repo);

git(repo, "init", "-b", "main");

const definition = join(repo, ".claude", "skills", "check-docs");

mkdirSync(definition, { recursive: true });

writeFileSync(
  join(definition, "SKILL.md"),
  "---\ndescription: Check spelling\ndisable-model-invocation: true\n---\nPrivate skill body",
);

git(repo, "add", ".");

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
  join(definition, "SKILL.md"),
  "---\ndescription: Dirty description\n---\nUnsaved instructions",
);

writeFileSync(
  join(home, "codex"),
  `#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict");
const send=data=>console.log(JSON.stringify(data));
if(process.argv[2]==="app-server"){
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params}=JSON.parse(line);
  if(method==="initialize")send({id,result:{userAgent:"fixture"}});
  if(method==="skills/list"){
    const cwd=params.cwds[0];
    const record={enabled:true,scope:"repo",path:"/private/remove-this",description:"Inspect changes"};
    send({id,result:{data:[{cwd,skills:[{...record,name:"audit"},{...record,name:"audit-all"},{...record,name:"hidden",enabled:false}]}]}});
  }
});
}else{
  const prompt=require("node:fs").readFileSync(0,"utf8");
  assert.ok(prompt.includes("Try $audit-all carefully"));
  send({type:"item.completed",item:{type:"agent_message",text:"Codex received skill"}});
  send({type:"turn.completed"});
}
`,
  { mode: 0o755 },
);

writeFileSync(
  join(home, "claude"),
  `#!/usr/bin/env node
if(["debug","--help"].includes(process.argv[2]))process.exit(0);
const assert=require("node:assert/strict");
assert.ok(process.argv.includes("--input-format"));
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {message}=JSON.parse(line);
  assert.ok(message.content[0].text.includes("Codex received skill"));
  assert.equal(message.content[1].text,"/check-docs spelling please");
  console.log(JSON.stringify({type:"result",result:"Claude received skill"}));
});
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    HOME: home,
    CLAUDE_CONFIG_DIR: join(home, "personal"),
    CODEX_HOME: home,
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

  const menu = page.getByRole("listbox", { name: "Commands and skills" });
  const option = (name: RegExp) => menu.getByRole("option", { name });

  await message.fill("/limits");
  await menu
    .getByRole("option", { name: /usage-limits/, selected: true })
    .waitFor();
  await message.fill("/reasoning");
  await option(/\/model/).waitFor();
  await message.fill("Keep this draft\n/mod");
  await option(/\/model/).waitFor();
  await message.press("Enter");
  await field("Search models").waitFor();
  await page.keyboard.press("Escape");
  assert.equal((await message.innerText()).trim(), "Keep this draft");
  await message.fill("Try /skill:adt");
  await option(/audit-all/).waitFor();
  await message.fill("Try /aud");
  await option(/audit-all/).waitFor();
  assert.equal(await option(/hidden/).count(), 0);
  await message.press("ArrowDown");
  await menu
    .getByRole("option", { name: /audit-all/, selected: true })
    .waitFor();
  await message.press("Tab");
  await page.keyboard.type("carefully");
  assert.equal(await message.innerText(), "Try $audit-all carefully");
  await chooseProvider(page, "claude-code");
  const reply = page.waitForResponse((r) => r.url().endsWith("/api/context"));
  await message.fill("$check");
  await option(/Check spelling/).waitFor();
  const raw = await (await reply).text();
  assert.doesNotMatch(
    raw,
    /Dirty description|Private skill body|SKILL.md|remove-this/,
  );
  assert.equal(await option(/audit/).count(), 0);
  await message.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await chooseProvider(page, "codex");
  await message.fill("Try $audit-all carefully");
  await click("Send request");
  await see("Codex received skill");
  await message.fill("/");
  await option(/audit-all/).waitFor();
  await message.press("ArrowUp");
  await menu
    .getByRole("option", { name: /audit-all/, selected: true })
    .waitFor();
  await option(/audit-all/).click();
  assert.equal((await message.innerText()).trim(), "$audit-all");
  await message.fill("");
  await click("Settings");
  await click("Chat");

  const toggle = page.getByRole("switch", {
    name: "Show skills in slash menu",
  });

  assert(await toggle.isChecked());
  await toggle.click();
  await page
    .getByRole("switch", { name: "Show skills in slash menu", checked: false })
    .waitFor();
  await page.getByRole("switch", { name: "Rich text composer" }).click();
  await page
    .getByRole("switch", { name: "Rich text composer", checked: false })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await see("Codex received skill");
  await chooseProvider(page, "claude-code");
  await page.setViewportSize({ width: 390, height: 840 });
  await message.fill("/");
  await option(/\/compact/).waitFor();
  assert.equal(await option(/check-docs/).count(), 0);
  await message.fill("Check $check");
  await option(/manual only.*Check spelling/).click();
  assert.equal(await message.inputValue(), "Check $check-docs ");
  await page.keyboard.type("spelling please");
  await click("Send request");
  await see("Claude received skill");
  assert.deepEqual(errors, []);
  console.log(
    "Skills, slash menu, keyboard, HEAD, mobile, provider routing and preferences passed.",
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
