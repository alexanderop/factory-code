import { chromium } from "playwright";
import { once } from "node:events";
import { spawn } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { readPrompt } from "./rich-composer.ts";
import { git } from "../server/adapters/workspace.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";

const home = mkdtempSync(join(tmpdir(), "factory-design-"));
const repo = join(home, "demo");

mkdirSync(repo);

git(repo, "init", "-b", "main");

writeFileSync(join(repo, "style.css"), ":root { --action: #ff6bed }");

git(repo, "add", "style.css");

git(
  repo,
  "-c",
  "user.name=Demo",
  "-c",
  "user.email=demo@example.org",
  "commit",
  "-m",
  "Demo",
);

const research = {
  summary: "A pink primary action",
  showcase: "<button>New idea</button>",
  tokens: [
    {
      name: "--action",
      value: "pink",
      usage: "Primary buttons",
      group: "Color",
      source: "style.css",
      line: 1,
    },
  ],
  components: [],
  patterns: [],
};

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
case "$1" in debug|--help) exit 0;; esac
if [ "$1" = "app-server" ]; then exit 0; fi
input=$(cat)
if printf '%s' "$@" | grep -q 'developer_instructions='; then
  case "$input" in
    *"Match our colors"*) flag=--styled ;;
    *"Rename the button"*) flag=--revision ;;
    *) flag= ;;
  esac
  "${process.execPath}" "${join(import.meta.dirname, "tool-client.ts")}" --prototype-test $flag "$@" || exit 3
  echo '{"type":"item.completed","item":{"type":"agent_message","text":"Try the calculator."}}'
  echo '{"type":"turn.completed"}'
  exit 0
fi
printf '%s' "$*" | grep -q -- '--sandbox read-only' || exit 1
while test -e "$(dirname "$0")/hold"; do sleep 0.05; done
if printf '%s' "$input" | grep -q 'Audit the saved design system'; then
cat <<'PATCH'
{"report":"Checked styles and components.","tokens":[],"components":[],"patterns":[],"remove":{"tokens":[],"components":[],"patterns":[]}}
PATCH
else
cat <<'KIT'
${JSON.stringify(research)}
KIT
fi
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    PATH: home + ":" + process.env.PATH,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_HOME: home,
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const ready = once(server.stdout, "data");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 940 } });

await traceJourney(page);

page.setDefaultTimeout(6500);

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const field = (name: string) =>
  page.getByRole("textbox", { name, exact: true });

const click = (name: string) => button(name).click();
const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

try {
  const [output] = await ready;
  await page.goto(output.toString().trim().split(" ").at(-1));
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();
  const message = field("Message");
  await message.fill("Prototype a calculator");
  await click("Send request");
  const calculator = page.frameLocator('iframe[title="Calculator"]');
  await calculator.getByRole("button", { name: "Compute" }).click();
  await calculator.getByText("42").waitFor();
  await page
    .getByText("Try the calculator.", { exact: true })
    .first()
    .waitFor();
  await page.reload();
  await calculator.getByText("Compute").waitFor();
  await message.fill("Rename the button");
  await message.press("Enter");
  await page
    .frameLocator('iframe[title="Revised calculator"]')
    .getByText("Calculate")
    .waitFor();
  await calculator.getByText("Compute").waitFor();
  await page.getByText("Try the calculator.", { exact: true }).nth(1).waitFor();
  assert.equal(await button("Generate design system").count(), 0);
  assert.deepEqual(
    readdirSync(repo).filter((name) => name !== ".git"),
    ["style.css"],
  );

  await page.keyboard.press("Control+k");
  const search = field("Search commands and threads");
  await search.fill("Design system");
  await search.press("Enter");
  await button("Generate design system").waitFor();
  assert.equal(await button("Prototypes").count(), 0);
  const hold = join(home, "hold");
  writeFileSync(hold, "");
  await click("Generate design system");
  await button("Stop generation").waitFor();
  await click("Close Design tab");
  await message.fill("Keep this draft");
  await page.reload();
  await click("Agent activity");
  const tasks = page.getByRole("region", { name: "Agent activity" });
  await tasks
    .getByRole("button", { name: /Research design system.*Inspect/ })
    .click();
  await button("Stop generation").waitFor();
  await click("Guidance");
  await field("Design guidance").fill("Unsaved work");
  rmSync(hold);
  await page.getByText("Research design system · Ready").waitFor();
  assert.equal(await field("Design guidance").inputValue(), "Unsaved work");
  await click("System");
  await page.getByText("--action", { exact: true }).click();
  await page.getByText("CSS declaration verified").waitFor();
  await page.getByText("#ff6bed", { exact: true }).waitFor();
  await page
    .frameLocator('iframe[title="Component preview"]')
    .getByText("New idea")
    .waitFor();
  await click("Check for updates");
  await page.getByText("No design changes found").waitFor();
  writeFileSync(join(repo, "style.css"), ":root { --action: #123456 }");
  await click("Check for updates");
  await page.getByText("1 proposed change").waitFor();
  await page.getByText("#ff6bed", { exact: true }).waitFor();
  await page.reload();
  await click("Apply update");
  await page.getByText("#123456", { exact: true }).waitFor();
  await click("Guidance");
  await field("Design guidance").fill("Always use a single primary action.");
  await click("Save guidance");
  await page
    .getByRole("button", { name: "Save guidance", disabled: true })
    .waitFor();
  await click("Close Design tab");
  assert.equal(await readPrompt(message), "Keep this draft");
  await message.fill("Match our colors");
  await message.press("Enter");
  const branded = page.frameLocator('iframe[title="Branded calculator"]');
  const calculate = branded.getByRole("button", { name: "Calculate" });
  await calculate.waitFor();
  assert.equal(
    await calculate.evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(18, 52, 86)",
  );
  await calculate.click();
  await branded.getByText("42").waitFor();
  await page.getByText("Try the calculator.", { exact: true }).nth(2).waitFor();

  // Scratch threads get neither the last project's tokens nor its HTML history.
  await message.click();
  await page.keyboard.press("Control+Alt+n");
  await button("Scratch workspace").waitFor();
  assert.equal(await button("Design system").count(), 0);
  await message.fill("Prototype a calculator without a project");
  await click("Send request");
  await calculator.getByText("Compute").waitFor();
  await page.getByText("Run completed", { exact: true }).waitFor();
  // Full-height content plus the frame gutter must settle. Later user
  // interactions should still resize the frame in both directions.
  const body = calculator.locator("body");
  await body.evaluate(async (el) => {
    const main = document.createElement("main");
    main.style.minHeight = "100vh";
    el.append(main);

    for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame);
  });
  const frame = page.locator('iframe[title="Calculator"]');
  const height = Number(await frame.getAttribute("height"));
  assert.ok(height > 80 && height < 200, "viewport height should settle");
  await calculator.locator("main").evaluate((el) => {
    el.style.minHeight = "420px";
  });
  await page.locator('iframe[title="Calculator"][height^="4"]').waitFor();
  await calculator.locator("main").evaluate((el) => el.remove());
  await page.locator('iframe[title="Calculator"][height="80"]').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Inline prototypes, follow-up edits, optional tokens and background research passed.",
  );
} catch (error) {
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  await captureFailure(browser);
  throw error;
} finally {
  await browser.close();
  server.kill();
  rmSync(home, { recursive: true, force: true });
}
