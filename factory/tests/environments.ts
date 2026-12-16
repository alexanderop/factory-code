import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { manual } from "./pdfFixture.ts";
import { DailyChange } from "../shared/daily.ts";
import { factoryClient } from "../shared/client.ts";
import { Action } from "../shared/contracts.ts";
import { branchPoint } from "../shared/forks.ts";
import { FileRequest } from "../shared/files.ts";
import { Connected } from "../shared/connected.ts";
import { ProjectRequest, scriptDefaults } from "../shared/projectActions.ts";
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
import { initExample } from "./example.ts";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-environments-"));
const checkout = initExample(join(home, "host"));
const local = initExample(join(home, "desktop"));
const token = "fixture-only-not-a-real-credential-012345";
const bin = join(home, "bin");

mkdirSync(bin);

writeFileSync(join(home, "remote.pdf"), manual(2));

writeFileSync(
  join(bin, "codex"),
  `#!/bin/sh
test -z "$FACTORY_CODE_RUNNER_TOKEN" && test -z "$FACTORY_CODE_TOKEN_TEST" || exit 6
if test "$TEST_LOCATION" = remote && ! printf '%s\\n' "$@" | grep -q 'tools.ask_user'; then exit 7; fi
cat > request.txt
if grep -q "wait for cancellation" request.txt; then exec sleep 45; fi
echo "$TEST_LOCATION" > where.txt
cp "${home}/remote.pdf" remote.pdf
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
    FACTORY_CODE_RUNNER_TERMINAL: "1",
    FACTORY_CODE_RUNNER_WORKSPACE: "1",
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
  });

  const desktop = () =>
    launch("tests/fixtureServer.ts", {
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
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open where.txt");
  await page.getByText("remote", { exact: true }).last().waitFor();
  await click("Activity");
  await click("Toggle terminal");
  const shell = page.locator(".shell-screen[data-connected=true]");
  await shell.waitFor();
  await shell.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type('echo "verified-$TEST_LOCATION"');
  await page.keyboard.press("Enter");
  await page
    .locator(".xterm-rows")
    .getByText("verified-remote", { exact: true })
    .waitFor();
  await click("Move terminal to right");
  await page
    .getByRole("complementary", { name: "Terminal tabs" })
    .locator(".xterm-rows")
    .getByText("verified-remote", { exact: true })
    .waitFor();
  await click("Kill terminal");
  await button("Reconnect").waitFor();
  await click("Hide terminal");
  await page.keyboard.press("Control+Shift+n");
  await click("Run on Local");
  await click("Studio Mac");
  await message.fill("wait for cancellation");
  await click("Review remote run");
  await click("Start remote run");
  await click("Stop");
  await page.getByText("Stopped by you.", { exact: true }).waitFor();
  await page.keyboard.press("Control+Shift+n");
  await button("Run on Local").waitFor();
  await page.getByRole("combobox", { name: "Workflow" }).selectOption("direct");
  await message.fill("Local only");
  await click("Send request");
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
  const api = factoryClient(restarted.url);
  assert(
    (await api.connected(Connected.cases.Diagnostics.make({}))).some(
      (row) => row.title === "Studio Mac",
    ),
  );

  const parent = (await api.state()).runs.find(
    (r) => r.remote && r.status === "completed",
  )!;

  assert(parent?.paired?.workspace);
  const { id, project } = parent;

  const pdf = await fetch(restarted.url + "/api/document", {
    method: "POST",
    headers: {
      Origin: restarted.url,
      "Content-Type": "application/json",
      "X-Factory-Code": "1",
    },
    body: JSON.stringify({
      id,
      version: parent.workspaceVersion ?? "",
      path: "remote.pdf",
    }),
  });

  assert.equal(pdf.status, 200);
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), manual(2));

  const files = (request: FileRequest) =>
    api.act(Action.cases.Files.make({ id, request }));

  const file = (await files(FileRequest.cases.Read.make({ path: "where.txt" })))
    .files?.file;

  assert(file);
  assert.equal(file.text.trim(), "remote");
  await files(FileRequest.cases.Save.make({ ...file, text: "remote update" }));
  await assert.rejects(
    files(FileRequest.cases.Save.make({ ...file, text: "stale write" })),
  );
  await assert.rejects(
    files(FileRequest.cases.Read.make({ path: "../outside" })),
  );
  const expected = branchPoint(parent, null);

  const side = await api.act(
    Action.cases.SideChat.make({
      id,
      expected,
      prompt: "",
      provider: "codex",
      model: "",
    }),
  );

  const child = side.state.runs.find((r) => r.id === side.id)!;
  assert.equal(child.remote?.environment, parent.remote?.environment);
  await api.act(
    Action.cases.DeleteSide.make({
      id: side.id,
      version: child.updated,
      unused: true,
    }),
  );

  const fork = await api.act(
    Action.cases.BranchThread.make({
      id,
      expected,
      title: "Remote fork",
      reply: null,
    }),
  );

  assert.equal(
    fork.state.runs.find((r) => r.id === fork.id)?.origin?.thread,
    id,
  );

  const plan = await api.act(
    Action.cases.CheckRewind.make({ id, index: 0, version: parent.updated }),
  );

  assert(plan.rewindPlan);

  const rewound = await api.act(
    Action.cases.Rewind.make({
      id,
      token: plan.rewindPlan.token,
      files: false,
    }),
  );

  assert.equal(rewound.state.runs.find((r) => r.id === id)?.entries.length, 0);

  const script = {
    ...scriptDefaults,
    id: "remote-test",
    command: "echo $TEST_LOCATION > action.txt",
    name: "Remote test",
  };

  await api.scripts(
    ProjectRequest.cases.Save.make({ project, revision: 0, items: [script] }),
  );

  const launched = await api.scripts(
    ProjectRequest.cases.Run.make({
      project,
      revision: 1,
      script: script.id,
      thread: fork.id,
      workspace: "",
    }),
  );

  assert("slot" in launched);
  await expectRemoteFile();
  const state = await api.state();
  await api.act(
    Action.cases.Daily.make({
      revision: state.daily?.revision ?? 0,
      change: DailyChange.cases.Access.make({
        environment: parent.remote!.environment,
        mode: "Read only",
      }),
    }),
  );
  await files(FileRequest.cases.List.make({}));
  await assert.rejects(
    files(
      FileRequest.cases.Create.make({ path: "blocked.md", revision: "new" }),
    ),
    /restricted/,
  );

  async function expectRemoteFile() {
    for (let i = 0; i < 40; i++) {
      const listed = await files(FileRequest.cases.List.make({}));

      if (listed.files?.paths.includes("action.txt")) {
        assert.equal(
          (
            await files(FileRequest.cases.Read.make({ path: "action.txt" }))
          ).files?.file?.text.trim(),
          "remote",
        );

        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    assert.fail("Remote project action did not run.");
  }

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
