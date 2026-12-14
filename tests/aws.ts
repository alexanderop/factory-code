import { createServer } from "node:http";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { readPrompt } from "./rich-composer.ts";
import { chromium } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { git } from "../server/adapters/workspace.ts";

const home = mkdtempSync(join(tmpdir(), "factory-aws-"));
const repo = join(home, "plain");

mkdirSync(repo);

git(repo, "init", "-b", "main");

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

const config = join(home, "config");
const credentials = join(home, "credentials");

writeFileSync(
  config,
  "[profile team]\nregion=eu-central-1\n[profile sso]\nregion=eu-central-1\nsso_session=staff\n[profile blank]\noutput=json\n",
);

writeFileSync(
  credentials,
  "[team]\naws_access_key_id=test\naws_secret_access_key=test\n",
);

writeFileSync(
  join(home, "aws"),
  `#!/bin/sh
test "$*" = "sso login --profile sso --no-cli-pager" || exit 3
touch "$FACTORY_CODE_HOME/login"
exit 1
`,
  { mode: 0o755 },
);

let trend = false;
let partial = true;

const aws = createServer(async (req, res) => {
  const parts: Buffer[] = [];

  for await (const buf of req) parts.push(buf);
  const text = Buffer.concat(parts).toString();

  if (text.includes("GetCallerIdentity")) {
    res.setHeader("Content-Type", "text/xml");
    res.end(
      "<GetCallerIdentityResponse><GetCallerIdentityResult><Arn>arn:aws:iam::123456789012:user/test</Arn><Account>123456789012</Account><UserId>test</UserId></GetCallerIdentityResult></GetCallerIdentityResponse>",
    );

    return;
  }

  const operation = String(req.headers["x-amz-target"]).split(".").at(-1);
  res.setHeader("Content-Type", "application/x-amz-json-1.1");

  if (operation === "DescribeLogGroups")
    res.end(
      JSON.stringify({
        logGroups: [
          { logGroupName: "/checkout" },
          { logGroupName: "/payments" },
        ],
      }),
    );
  else if (operation === "StartQuery") {
    assert.equal(JSON.parse(text).logGroupName, "/checkout");
    trend = text.includes("stats count");
    res.end(JSON.stringify({ queryId: "fixture" }));
  } else if (operation === "GetQueryResults") {
    if (partial) {
      partial = false;
      res.end(JSON.stringify({ status: "Running", results: [] }));

      return;
    }

    const results = trend
      ? [
          [
            {
              field: "minute",
              value: String(Math.floor(Date.now() / 60000) - 2),
            },
            { field: "hits", value: "17" },
          ],
        ]
      : [
          [
            { field: "@timestamp", value: "2026-03-08 10:42:00.000" },
            { field: "@message", value: "Timeout token=sensitive" },
          ],
        ];

    res.end(
      JSON.stringify({
        status: "Complete",
        statistics: { bytesScanned: 2000 },
        results,
      }),
    );
  } else res.writeHead(400).end();
});

aws.listen(0, "127.0.0.1");

await once(aws, "listening");

const address = aws.address();

assert(address && address instanceof Object);

const endpoint = "http://127.0.0.1:" + address.port;

writeFileSync(
  join(home, "codex"),
  `#!/bin/sh
case "$1" in debug|--help|app-server) exit 0;; esac
set -eu
input=$(cat)
option=""
if echo "$input" | grep -q "call approved tool"; then option="--enabled"; fi
if echo "$input" | grep -q "inspect after revocation"; then option=""; fi
"${process.execPath}" "${join(import.meta.dirname, "aws-client.ts")}" "$@" $option
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Checked tools"}}'
echo '{"type":"turn.completed"}'
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ["server/main.ts"], {
  env: {
    ...process.env,
    AWS_CONFIG_FILE: config,
    AWS_SHARED_CREDENTIALS_FILE: credentials,
    AWS_ENDPOINT_URL_STS: endpoint,
    AWS_ENDPOINT_URL_CLOUDWATCH_LOGS: endpoint,
    AWS_ENDPOINT_URL: endpoint,
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_REGION: "",
    AWS_DEFAULT_REGION: "",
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
  await button("Add project").first().click();
  await field("~/Projects/my-app").fill(repo);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  await message.fill("inspect available tools");
  await click("Send request");
  await see("Checked tools");
  await click("Toggle right panel");
  await click("CloudWatch");
  const panel = page.getByRole("tabpanel", { name: "CloudWatch" });
  const profile = panel.getByRole("combobox", { name: "AWS profile" });
  await profile.selectOption("blank");
  assert(await button("Connect").isDisabled());
  await profile.selectOption("sso");
  assert(!existsSync(join(home, "login")));
  await click("Sign in with AWS SSO");
  await panel.getByText(/SSO failed/).waitFor();
  assert(existsSync(join(home, "login")));
  await profile.selectOption("team");
  assert.equal(await field("Region").inputValue(), "eu-central-1");
  await click("Connect");
  await see("Account 123456789012");
  await click("Enter a group name or prefix");
  await field("Log group name or prefix").fill("/check");
  await click("Find groups");
  await panel
    .getByRole("combobox", { name: "Available log groups" })
    .selectOption("/checkout");
  await click("Trend");
  await click("Run query");
  await see("17 error matches");
  await click("Investigate with agent");
  assert.match(await readPrompt(message), /Matches per minute/);
  await click("Errors");
  await click("Run query");
  await see("Timeout token=[redacted]");
  await field("Filter results").fill("absent");
  await see("No matching messages.");
  await field("Filter results").fill("");
  await message.fill("Preserve draft");
  await click("Add to draft");
  assert.match(
    await readPrompt(message),
    /Preserve draft[\s\S]*Timeout token=\[redacted\]/,
  );
  const allow = panel.getByRole("switch");
  await allow.click();
  await panel.getByRole("switch", { checked: true }).waitFor();
  await message.fill("call approved tool");
  await click("Send request");
  await page.locator(".aws-card").getByText("17 error matches").waitFor();
  await page.getByText("Checked tools", { exact: true }).nth(1).waitFor();
  await page.reload();
  await panel.getByRole("switch", { checked: true }).waitFor();
  await allow.click();
  await panel.getByRole("switch", { checked: false }).waitFor();
  await message.fill("inspect after revocation");
  await click("Send request");
  await page.getByText("Checked tools", { exact: true }).nth(2).waitFor();
  await click("Switch profile");
  await profile.selectOption("blank");
  assert(await button("Connect").isDisabled());
  await page.setViewportSize({ width: 375, height: 720 });
  await click("Toggle right panel");
  await panel.waitFor();
  assert(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
  assert.deepEqual(errors, []);
  console.log(
    "CloudWatch profile discovery, IAM verification, queries, draft and MCP passed.",
  );
} catch (error) {
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  await captureFailure(browser);
  throw error;
} finally {
  aws.close();
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
