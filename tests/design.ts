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

const item = {
  title: "Quick picker",
  description: "Inline controls",
  html: "<button onclick='this.textContent=&quot;Picked&quot;'>Pick</button>",
};

const pair = { concepts: [item, { ...item, title: "Menu" }] };

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
case "$*" in
 *"--sandbox read-only"*) ;;
 *) exit 1;;
esac
input=$(cat)
if printf '%s' "$input" | grep -q 'Audit the saved design system'; then
cat <<'PATCH'
{"report":"Checked styles and components.","tokens":[],"components":[],"patterns":[],"remove":{"tokens":[],"components":[],"patterns":[]}}
PATCH
elif printf '%s' "$input" | grep -q 'genuinely different'; then
cat <<'PAIR'
${JSON.stringify(pair)}
PAIR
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
  await click("Project design");
  await click("Generate design system");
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
  await click("Project design");
  await click("Apply update");
  await page.getByText("#123456", { exact: true }).waitFor();
  await click("Guidance");
  await field("Design guidance").fill("Always use a single primary action.");
  await click("Save guidance");
  await page
    .getByRole("button", { name: "Save guidance", disabled: true })
    .waitFor();
  await click("Prototypes");
  await click("New prototype");
  await field("Describe a screen or interaction").fill("Choose a template");
  await click("Generate prototypes");
  const preview = page.frameLocator('iframe[title="Quick picker"]');
  await preview.getByRole("button", { name: "Pick" }).click();
  await preview.getByText("Picked").waitFor();
  await page.frameLocator('iframe[title="Menu"]').getByText("Pick").waitFor();
  await click("Favorite");
  await button("Remove favorite").waitFor();
  await click("Phone width");
  await page.reload();
  await click("Project design");
  await click("Prototypes");
  await button("Remove favorite").waitFor();
  await click("Implement in new draft");
  const text = await readPrompt(field("Message"));
  assert.match(text, /Quick picker/);
  assert.match(text, /design_context/);
  assert.deepEqual(readdirSync(repo).sort(), [".git", "style.css"]);
  assert.deepEqual(errors, []);
  console.log(
    "Design research, comparison, sandbox, persistence and implementation draft passed.",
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
