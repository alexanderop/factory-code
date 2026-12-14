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

const home = mkdtempSync(join(tmpdir(), "factory-code-environments-"));
const checkout = initExample(join(home, "host"));
const local = initExample(join(home, "desktop"));
const token = "fixture-only-not-a-real-credential-012345";
const bin = join(home, "bin");

mkdirSync(bin);

writeFileSync(
  join(bin, "codex"),
  `#!/bin/sh
test -z "$FACTORY_CODE_RUNNER_TOKEN" && test -z "$FACTORY_CODE_TOKEN_TEST" || exit 6
if test "$TEST_LOCATION" = remote && ! printf '%s\\n' "$@" | grep -q 'tools.ask_user'; then exit 7; fi
cat > request.txt
if grep -q "wait for cancellation" request.txt; then exec sleep 45; fi
echo "$TEST_LOCATION" > where.txt
echo '{"type":"turn.completed","usage":{"input_tokens":800,"output_tokens":200}}'
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Work done on '${"$TEST_LOCATION"}'"}}'
`,
  { mode: 0o755 },
);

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
const page = await browser.newPage({ viewport: { width: 1250, height: 850 } });

page.setDefaultTimeout(9500);

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();

const input = (name: string) =>
  page.getByRole("textbox", { name, exact: true });

const message = input("Message");
const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

const shot = async (name: string) => {
  if (process.env.TRACE_SCREEN)
    await page.screenshot({
      path: join(process.env.TRACE_SCREEN, name + ".png"),
      animations: "disabled",
    });
};

try {
  const { url: host } = await launch("server/runner.ts", {
    FACTORY_CODE_RUNNER_TOKEN: token,
    FACTORY_CODE_RUNNER_PROJECTS: JSON.stringify({ demo: checkout }),
    FACTORY_CODE_RUNNER_HOME: join(home, "runner-db"),
    FACTORY_CODE_RUNNER_PORT: "0",
    TEST_LOCATION: "remote",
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
  await message.fill("Please improve the example");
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
  await shot("picker");
  await click("Studio Mac");
  assert.equal(await message.innerText(), "Please improve the example");
  await click("Review remote run");
  await button("Start remote run").waitFor();
  await shot("remote");
  await click("Cancel");
  assert(!existsSync(join(home, "runner-db/worktrees")));
  await click("Review remote run");
  await click("Start remote run");
  await button("Approve & continue").waitFor();
  await click("Open diff");
  await page.getByText("where.txt", { exact: true }).first().waitFor();
  await click("Activity");
  await shot("approval");
  client.child.kill();
  await once(client.child, "exit");
  const restarted = await desktop();
  await page.goto(restarted.url);
  await click("Approve & continue");
  await page.getByText("Work done on remote", { exact: true }).nth(3).waitFor();
  await page.keyboard.press("Control+n");
  await click("Run on Local");
  await click("Studio Mac");
  await message.fill("wait for cancellation");
  await click("Review remote run");
  await click("Start remote run");
  await click("Stop");
  await page.getByText("Stopped by you.", { exact: true }).waitFor();
  await page.keyboard.press("Control+n");
  await button("Run on Local").waitFor();
  await page.getByRole("combobox", { name: "Workflow" }).selectOption("direct");
  await message.fill("Local only");
  await click("Send request");
  await click("Start run");
  await page.getByText("Work done on local", { exact: true }).waitFor();
  await click("Usage");
  const usage = page.getByRole("dialog", { name: "Usage" });

  const environment = usage.getByRole("combobox", {
    name: "Usage environment",
  });

  await environment.selectOption({ label: "Studio Mac" });
  await usage.getByText("4,000", { exact: true }).first().waitFor();
  await usage
    .locator(".usage-group")
    .filter({ has: page.getByRole("heading", { name: "Projects" }) })
    .getByText("todo-app", { exact: true })
    .waitFor();
  await environment.selectOption({ label: "Local" });
  await usage.getByText("1,000", { exact: true }).first().waitFor();
  await page.keyboard.press("Escape");
  assert.equal(git(local, "status", "--short"), "");
  assert.equal(git(checkout, "status", "--short"), "");
  assert(
    !readFileSync(join(home, "local-db/factory-code.sqlite")).includes(token),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Remote host, environment picker, cancellation, workflow, diff, restart, approval and direct local fallback passed.",
  );
} catch (e) {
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
