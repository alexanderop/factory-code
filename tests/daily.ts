import { chooseProvider } from "./modelControls.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import { initExample } from "./example.ts";
import { readPrompt } from "./rich-composer.ts";

const home = mkdtempSync(join(tmpdir(), "factory-daily-"));
const repo = initExample(join(home, "project"));

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
cat >/dev/null
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Scheduled work finished"}}'
`,
  { mode: 0o755 },
);

const driver = join(home, "acp.cjs");

writeFileSync(
  join(home, "opencode"),
  `#!/bin/sh
if [ "$1" = "models" ]; then echo "demo/quick"; exit 0; fi
exit 1
`,
  { mode: 0o755 },
);

writeFileSync(join(home, "gemini"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

writeFileSync(
  join(home, "copilot"),
  `#!/bin/sh
test "$*" = "--acp --stdio" || exit 1
exec node "$FACTORY_CODE_HOME/acp.cjs" copilot
`,
  { mode: 0o755 },
);

writeFileSync(
  driver,
  `
const copilot=process.argv[2]==="copilot"
const answer=copilot?"Copilot answered":"ACP answered"
let model="auto", effort=""
function config(){
  const options=[{id:"engine",category:"model",type:"select",currentValue:model,options:[{value:"auto",name:"Auto"},{value:"pilot-deep",name:"Pilot Deep"}]}]
  if(model==="pilot-deep")options.push({id:"depth",category:"thought_level",type:"select",currentValue:effort||"low",options:[{value:"low",name:"Low"},{value:"high",name:"High"}]})
  return options
}
const send=frame=>console.log(JSON.stringify({jsonrpc:"2.0",...frame}))
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params}=JSON.parse(line)
  if(method==="initialize")send({id,result:{protocolVersion:1}})
  if(method==="session/new")send({id,result:{sessionId:"example",configOptions:copilot?config():[]}})
  if(method==="session/set_config_option"){
    if(params.configId==="engine")model=params.value
    if(params.configId==="depth")effort=params.value
    send({id,result:{configOptions:config()}})
  }
  if(method==="session/prompt"&&params.prompt[0].text.includes("Prepared request")){
    if(copilot && (model!=="pilot-deep"||effort!=="high"))return send({id,error:{code:-1}})
    send({method:"session/update",params:{sessionId:"example",update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:answer}}}})
    send({id,result:{stopReason:"end_turn"}})
  }
})
`,
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_ACP: process.execPath,
    FACTORY_CODE_ACP_ARGS: JSON.stringify([driver]),
    FACTORY_CODE_ALLOWED_PERMISSIONS: "standard,supervised",
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();

const context = await browser.newContext({
  viewport: { width: 1380, height: 920 },
});

const page = await context.newPage();

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (err) => errors.push(err.message));

page.setDefaultTimeout(7500);

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();
const label = (name: string) => page.getByLabel(name, { exact: true });

const field = (name: string) =>
  page.getByRole("textbox", { name, exact: true });

try {
  const [line] = await once(server.stdout, "data");
  await page.goto(line.toString().trim().split(" ").at(-1));
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  assert.equal(await button("Permissions").count(), 0);
  await click("Choose models");
  await click("Permissions");
  assert.equal(await button("Full access").count(), 0);
  await page.keyboard.press("Escape");
  await click("Worktree options");
  await label("Sparse folders, comma separated").fill("src");
  await label("Group worktree folders by").selectOption("project");
  await click("Save worktree options");
  await page
    .getByRole("button", { name: "Save worktree options", disabled: false })
    .waitFor();
  await page.keyboard.press("Escape");
  await field("Message").fill("Prepared request");
  await click("Open draft terminal");
  await button("Kill terminal").waitFor();
  assert.equal(await readPrompt(field("Message")), "Prepared request");
  await click("Kill terminal");
  await chooseProvider(page, "acp");
  await click("Send request");
  await page.getByText("ACP answered", { exact: true }).waitFor();
  await click("Choose models");
  await click("OpenCode");
  await button("OpenCode · demo/quick").waitFor();
  await click("Gemini CLI");
  await page
    .getByRole("alert")
    .filter({ hasText: "Could not read models" })
    .waitFor();
  await button("Gemini CLI · Provider default").waitFor();
  await click("GitHub Copilot CLI");
  await page
    .getByText("GitHub Copilot CLI · 2 found", { exact: true })
    .waitFor();
  await click("Star GitHub Copilot CLI · pilot-deep");
  await button("Unstar GitHub Copilot CLI · pilot-deep").waitFor();
  await click("Favorites");
  await button("GitHub Copilot CLI · pilot-deep").waitFor();
  await field("Search models").fill("pilot deep");
  await click("GitHub Copilot CLI · pilot-deep");
  await page.getByRole("radio", { name: "High", exact: true }).click();
  assert.match(
    (await button("Choose models").getAttribute("title")) ?? "",
    /pilot-deep · High/,
  );
  await field("Message").fill("Prepared request for Copilot");
  await click("Send request");
  await page.getByText("Copilot answered", { exact: true }).waitFor();
  await click("Prompt tools");
  await field("Plan or Markdown checklist").fill("- [ ] Run tests");
  await click("Save plan");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.reload();
  await click("Prompt tools");
  assert.equal(
    await field("Plan or Markdown checklist").inputValue(),
    "- [ ] Run tests",
  );
  await page.keyboard.press("Escape");
  await click("Settings");
  await click("Connected workspaces");
  await click("Services");
  await click("Diagnostics");
  await page.getByText("Installed agents", { exact: true }).waitFor();
  await click("Outbox");
  const other = await context.newPage();
  other.setDefaultTimeout(7500);
  await other.goto(page.url());

  for (const name of ["Settings", "Connected workspaces", "Outbox"])
    await other.getByRole("button", { name, exact: true }).click();
  await context.setOffline(true);
  await field("Follow-up message").fill("Offline test");
  await click("Queue on this device");
  await page.getByText("Offline test", { exact: true }).waitFor();
  await other
    .getByRole("textbox", { name: "Follow-up message" })
    .fill("Prepared request from another tab");
  await other.getByRole("button", { name: "Queue on this device" }).click();
  await other
    .getByText("Prepared request from another tab", { exact: true })
    .waitFor();
  await page
    .getByText("Prepared request from another tab", { exact: true })
    .waitFor();
  await context.setOffline(false);
  await page.reload();
  await click("Settings");
  await click("Connected workspaces");
  await click("Outbox");
  await page.getByText("Offline test", { exact: true }).waitFor();
  await button("Discard").first().click();
  await page
    .getByText("Offline test", { exact: true })
    .waitFor({ state: "hidden" });
  await other
    .getByText("Offline test", { exact: true })
    .waitFor({ state: "hidden" });
  await click("Send now");
  await other
    .getByRole("button", { name: "Send now", exact: true })
    .waitFor({ state: "hidden" });
  await other.getByText("Copilot answered", { exact: true }).nth(1).waitFor();
  await other.close();
  await click("Back to settings");
  await click("Automations");
  await label("Run with")
    .getByRole("option", { name: "GitHub Copilot CLI" })
    .waitFor({ state: "attached" });
  await field("Automation name").fill("Weekly review");
  await field("Scheduled task").fill("Review workspace");
  await label("First run in local time").fill("2099-01-01T10:00");
  await click("Schedule automation");
  await click("Pause");
  await click("Resume");
  await click("Run now");
  await click("Open run · completed");
  await page.getByText("Scheduled work finished", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Managed modes, draft terminal, plan persistence and scheduled worktree runs passed.",
  );
} catch (error) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-800));
  throw error;
} finally {
  await browser.close();
  server.kill();
  rmSync(home, { force: true, recursive: true });
}
