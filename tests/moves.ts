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
  renameSync,
} from "node:fs";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "../server/adapters/sqlite.ts";
import { initExample } from "./example.ts";
import { inspect } from "../server/adapters/workspace.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-code-moves-")));
const store = openStore(home, []);

store.put(inspect("fixture", initExample(home), true));

const repo = join(home, "destination");

renameSync(initExample(join(home, "another")), repo);

writeFileSync(join(repo, "CLAUDE.md"), "Check the destination instructions");

store.put(inspect("destination", repo));

store.close();

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
set -eu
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
  await click("No project");

  const run = async (text: string) => {
    await field.fill(text);
    await click("Send request");
  };

  await run("Remember this idea");
  await done.waitFor();
  const original = read("directories");
  const row = rail.getByRole("button", { name: /Remember this idea/ });
  const id = await row.getAttribute("data-thread-id");
  assert(id);
  await field.fill("Keep my unsent draft");
  await click("Toggle terminal");
  await page.locator(".shell-screen[data-connected=true]").waitFor();
  await done.click();
  await page.keyboard.press("Control+k");
  await page
    .getByRole("textbox", { name: "Search commands and threads" })
    .fill("move to project");
  await click("Move to project");
  await page
    .getByRole("textbox", { name: "Search projects by name or path" })
    .fill("DESTIN");
  await page
    .getByRole("button", { name: /^destination .*destination$/ })
    .click();
  await click("Move thread");
  await field.getByText("Keep my unsent draft").waitFor();
  await page
    .getByText(/Workspace changed from/)
    .first()
    .waitFor();
  assert.equal(existsSync(join(repo, "note.txt")), false);
  assert.equal(
    readFileSync(join(original, "note.txt"), "utf8").trim(),
    "first line",
  );
  assert.equal(await row.getAttribute("data-thread-id"), id);
  await click("Toggle terminal");
  await page.locator(".shell-screen[data-connected=true]").waitFor();
  await page.keyboard.type(
    "pwd -P > moved-shell.tmp && mv moved-shell.tmp moved-shell.txt",
  );
  await page.keyboard.press("Enter");

  for (let i = 0; i < 100 && !existsSync(join(repo, "moved-shell.txt")); i++)
    await delay(30);
  assert.equal(read("destination/moved-shell.txt"), repo);
  await click("Toggle terminal");
  await run("Continue the idea");
  await page
    .getByText("Local agent finished", { exact: true })
    .nth(1)
    .waitFor();
  await done.waitFor();
  assert.deepEqual(read("directories").split("\n"), [original, repo]);
  assert.match(read("last-message"), /Remember this idea/);
  assert.match(read("last-message"), /Check the destination instructions/);
  const backup = join(home, "new-root");
  renameSync(repo, backup);
  await run("This must not reach the agent");
  await button("Check again").waitFor();
  assert.equal(await button("Send request").isEnabled(), false);
  await click("Check again");
  await page
    .getByText(/still unavailable/)
    .first()
    .waitFor();
  renameSync(backup, repo);
  await click("Check again");
  await button("Check again").waitFor({ state: "hidden" });
  renameSync(repo, backup);
  await run("Recover the folder");
  await click("Change project folder");
  await page.getByRole("textbox", { name: "Replacement folder" }).fill(backup);
  await click("Use folder");
  await button("Check again").waitFor({ state: "hidden" });
  await run("Use the recovered folder");
  await done.waitFor();
  assert.deepEqual(read("directories").split("\n"), [original, repo, backup]);
  await page.keyboard.press("Control+Alt+n");
  await run("Drag this thread");
  await done.waitFor();
  const scratch = read("directories").split("\n").at(-1)!;
  await click("Settings");
  await click("Threads");
  await page
    .getByRole("switch", { name: "Group active threads by project" })
    .click();
  await click("Close");
  const drag = rail.getByRole("button", { name: /Drag this thread/ });
  await drag.dragTo(rail.getByRole("button", { name: /Active · new-root/ }));
  await button("Move thread").waitFor();
  assert.equal(await button("Move thread").isEnabled(), true);
  await click("Cancel");
  await drag.click({ button: "right" });
  await click("Move to project");
  await click("Cancel");
  await click("Toggle thread details");
  await click("Browse files");
  await click("Open note.txt");
  await page.getByRole("textbox", { name: "Edit note.txt" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("unsaved work");
  await page.getByText("Unsaved", { exact: true }).waitFor();
  await click("Activity");
  renameSync(scratch, scratch + "-kept");
  await run("Recover from missing scratch");
  await click("Continue without project");
  await page.getByText("unsaved work", { exact: true }).waitFor();
  assert.equal(await button("Create scratch folder").isEnabled(), false);
  await click("Discard edits to note.txt");
  await click("Create scratch folder");
  await button("Check again").waitFor({ state: "hidden" });
  await run("Use fresh folder");
  await done.waitFor();
  const fresh = read("directories").split("\n").at(-1)!;
  assert.notEqual(fresh, scratch);
  assert(fresh.startsWith(join(home, "scratch") + "/"));
  assert.deepEqual(errors, []);
  console.log(
    "Project moves, terminal replacement, missing folder checks, shared project repair, drag, context menu and fresh scratch recovery passed.",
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
