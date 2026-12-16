import { Predicate } from "effect";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium } from "playwright";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import {
  existsSync,
  readFileSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample } from "./example.ts";
import { git, inspect } from "../server/adapters/workspace.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-code-scratch-")));
const store = openStore(home, []);

store.put(inspect("fixture", initExample(home), true));

store.close();

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
if [ "$1" = "debug" ]; then echo '{"models":[]}'; exit 0; fi
cat > "$FACTORY_CODE_HOME/last-message"
echo "$@" > "$FACTORY_CODE_HOME/last-args"
pwd -P >> "$FACTORY_CODE_HOME/directories"
if [ ! -f note.txt ]; then echo "first line" > note.txt; fi
printf '%s\\n' '{"type":"item.completed","item":{"type":"agent_message","text":"Local agent finished"}}' '{"type":"turn.completed"}'
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
    FACTORY_CODE_PORT: "0",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1370, height: 875 } });

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

page.setDefaultTimeout(6000);

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim().split(" ").at(-1);

  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  const click = (name: string) => button(name).click();
  const field = page.getByRole("textbox", { name: "Message", exact: true });
  const rail = page.getByRole("complementary");
  const read = (name: string) => readFileSync(join(home, name), "utf8").trim();
  const done = page.getByText("Run completed", { exact: true });
  await page.goto(url);
  await field.fill("Keep the normal project draft");
  await click("No project");
  await page.getByText(/Start in a new local folder/).waitFor();
  await field.fill("Scratch ideas");
  await page
    .locator(".choices")
    .getByRole("button", { name: "todo-app" })
    .click();
  await field.getByText("Keep the normal project draft").waitFor();
  await page.keyboard.press("Control+Alt+n");
  await field.getByText("Scratch ideas").waitFor();
  await page.reload();
  await field.getByText("Scratch ideas").waitFor();
  await button("Scratch workspace").waitFor();
  await click("Choose models");
  assert.equal(await page.getByText(/Shift-click a model/).count(), 0);
  await page.keyboard.press("Escape");
  // A committed Start can lose its HTTP response while the live feed succeeds.
  await page.route("**/api/action", async (route) => {
    if (!Predicate.isTagged(route.request().postDataJSON(), "Start"))
      return route.continue();
    const response = await route.fetch();
    assert(response.ok());
    await button("Agent activity").waitFor();
    await route.abort("connectionreset");
  });
  await click("Send request");
  await done.waitFor();
  await page.unroute("**/api/action");
  const cwd = read("directories");
  assert.equal(cwd.split("\n").length, 1);
  assert(cwd.startsWith(join(home, "scratch") + "/"));
  assert.equal(existsSync(join(cwd, ".git")), false);
  assert.match(read("last-args"), /--skip-git-repo-check/);
  assert.match(read("last-args"), /--sandbox workspace-write/);
  const row = rail.getByRole("button", { name: /Scratch ideas/ });
  const id = await row.getAttribute("data-thread-id");
  assert(id);
  await page.keyboard.press("Control+d");
  await field.waitFor();
  assert.equal(await button("Changes").count(), 0);
  symlinkSync(join(home, "last-args"), join(cwd, "outside.txt"));
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open note.txt");
  assert.equal(await button("Open outside.txt").count(), 0);
  await page.getByRole("textbox", { name: "Edit note.txt" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("edited from scratch");
  await button("Discard edits").waitFor();

  const warned = page.waitForEvent("dialog").then(async (dialog) => {
    assert.equal(dialog.type(), "beforeunload");
    await dialog.accept();
  });

  await Promise.all([page.reload(), warned]);
  await done.waitFor();
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open note.txt");
  await page
    .getByRole("textbox", { name: "Edit note.txt" })
    .getByText("edited from scratch")
    .waitFor();
  await click("Compare with disk");
  await page.getByText("first line", { exact: true }).waitFor();
  await click("Save file");
  await button("Reload file").waitFor();
  assert.equal(
    readFileSync(join(cwd, "note.txt"), "utf8"),
    "edited from scratch",
  );
  await click("Activity");
  await click("Toggle terminal");
  await page.locator(".shell-screen[data-connected=true]").waitFor();
  await page.keyboard.type("pwd -P > shell.tmp && mv shell.tmp shell.txt");
  await page.keyboard.press("Enter");

  for (let i = 0; i < 100 && !existsSync(join(cwd, "shell.txt")); i++)
    await delay(25);
  assert.equal(readFileSync(join(cwd, "shell.txt"), "utf8").trim(), cwd);
  await click("Kill terminal");
  await click("Hide terminal");
  await field.click();
  await page.keyboard.type("Read @note");
  await page.getByRole("option", { name: /note.txt/ }).click();
  await click("@note.txt");
  await page.getByText("edited from scratch", { exact: true }).waitFor();
  await click("Done");
  await click("Send request");
  await page
    .getByText("Local agent finished", { exact: true })
    .nth(1)
    .waitFor();
  await done.waitFor();
  assert.deepEqual(read("directories").split("\n"), [cwd, cwd]);
  await field.fill("Retain this follow-up");
  await click("Thread options");
  await click("Turn into project");
  await click("Create project here");
  await button("Scratch workspace").waitFor({ state: "hidden" });
  await field.getByText("Retain this follow-up").waitFor();
  await page.reload();
  await field.getByText("Retain this follow-up").waitFor();
  assert.equal(await row.getAttribute("data-thread-id"), id);
  await click("Thread options");
  await click("Initialize Git");
  await click("Connect Git");
  await click("Toggle thread details");
  await button("Changes").waitFor();
  assert.equal(git(cwd, "ls-files"), "");
  assert.equal(git(cwd, "branch", "--show-current").trim(), "main");
  await click("Changes");
  await click("Source control");
  await button("Stage note.txt").waitFor();
  await click("Activity");
  await field.fill("Continue in Git");
  await click("Send request");
  await page
    .getByText("Local agent finished", { exact: true })
    .nth(2)
    .waitFor();
  assert.doesNotMatch(read("last-args"), /--skip-git-repo-check/);
  assert.deepEqual(read("directories").split("\n"), [cwd, cwd, cwd]);
  await page.keyboard.press("Control+Alt+n");
  await field.fill("Temporary notes");
  // Delivery is uncertain before any live acknowledgement. Simulate a delayed
  // commit, then retry from the restored draft in the same tab.
  await page.route("**/api/action", (route) =>
    Predicate.isTagged(route.request().postDataJSON(), "Start")
      ? route.abort("connectionreset")
      : route.continue(),
  );

  const sent = page.waitForRequest(
    (req) =>
      req.url().endsWith("/api/action") &&
      Predicate.isTagged(req.postDataJSON(), "Start"),
  );

  await click("Send request");
  await page.getByText(/Could not confirm delivery/).waitFor();
  const original = await sent;
  await page.unroute("**/api/action");

  const accepted = await page.request.post(original.url(), {
    headers: original.headers(),
    data: original.postData()!,
  });

  assert(accepted.ok());
  await rail.getByRole("button", { name: /Temporary notes/ }).waitFor();
  await page.reload();
  await field.getByText("Temporary notes").waitFor();
  await click("Send request");
  await done.waitFor();
  assert.equal(read("directories").split("\n").length, 4);
  assert.equal(
    await rail.getByRole("button", { name: /Temporary notes/ }).count(),
    1,
  );
  const kept = read("directories").split("\n").at(-1)!;
  await click("Thread options");
  await click("Archive");
  await button("Scratch workspace").waitFor();
  await field.fill("Keep me after deletion");
  await rail.getByRole("button", { name: /^Archived/ }).click();
  await rail.getByRole("button", { name: /Temporary notes/ }).click();
  await click("Thread options");
  await click("Delete scratch thread");
  await click("Delete conversation");
  await field.getByText("Keep me after deletion").waitFor();
  await page.reload();
  await field.getByText("Keep me after deletion").waitFor();
  assert.equal(existsSync(join(kept, "note.txt")), true);
  await rail.getByRole("button", { name: "Add project", exact: true }).click();
  await page.getByRole("textbox", { name: "~/Projects/my-app" }).fill(kept);
  await click("Open plain folder");
  await page.getByText(/Work directly in this folder/).waitFor();
  await field.fill("Continue in a plain folder");
  await click("Send request");
  await done.waitFor();
  assert.equal(read("directories").split("\n").at(-1), kept);
  assert.equal(existsSync(join(kept, ".git")), false);
  assert.deepEqual(errors, []);
  console.log(
    "Scratch drafts, isolated folder, file editing, terminal, mentions, follow-up, promotion, Git initialization, retained files after deletion and plain folder projects passed.",
  );
} catch (e) {
  await captureFailure(browser);
  console.error((await page.locator("body").innerText()).slice(-1400), errors);
  throw e;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
