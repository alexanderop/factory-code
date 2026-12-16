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

let expression = "";
let traces = 0;
let metrics = 0;
let bills = 0;
const traceId = "1-65a10000-0123456789abcdef01234567";
let trend = false;
let incident = false;
let scans = 0;
let queryEnd = 0;
const started = Promise.withResolvers<void>();
const finish = Promise.withResolvers<void>();

function events() {
  const end = queryEnd;

  function event(
    min: number,
    ms: number,
    message: string,
    durationMs: number,
    requestId = "",
  ) {
    const error = message.startsWith("Timeout");

    return [
      { field: "@timestamp", value: String(end - min * 60000 + ms) },
      { field: "@logStream", value: error ? "payments" : "checkout" },
      {
        field: "@message",
        value: JSON.stringify({
          message,
          durationMs,
          requestId,
          level: error ? "error" : "info",
          token: "sensitive",
        }),
      },
    ];
  }

  return [
    event(13, 5200, "Timeout from payment", 4200, "req-checkout"),
    event(13, 3100, "Timeout from payment", 3000, "req-second"),
    event(13, 1000, "Payment started", 0, "req-checkout"),
    event(14, 150, "Checkout", 400),
    event(15, 100, "Checkout", 310),
    event(43, 1200, "Timeout from payment", 1350),
  ];
}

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

  if (operation === "GetMetricData") {
    metrics++;
    const input = JSON.parse(text);
    assert.deepEqual(input.MetricDataQueries[0].MetricStat.Metric.Dimensions, [
      { Name: "FunctionName", Value: "checkout-api" },
    ]);
    res.end(
      JSON.stringify({
        MetricDataResults: [
          {
            Id: "m0",
            StatusCode: "Complete",
            Timestamps: [input.EndTime - 120],
            Values: [27],
          },
        ],
      }),
    );

    return;
  }

  if (operation === "GetCostAndUsage") {
    bills++;
    const input = JSON.parse(text);
    assert.deepEqual(input.Filter.Dimensions, {
      Key: "LINKED_ACCOUNT",
      Values: ["123456789012"],
    });
    assert.deepEqual(input.GroupBy, [{ Type: "TAG", Key: "Workload" }]);

    const day = (i: number) =>
      new Date(Date.parse(input.TimePeriod.Start) + 86400000 * i)
        .toISOString()
        .slice(0, 10);

    res.end(
      JSON.stringify({
        ResultsByTime: Array.from({ length: 14 }, (_, i) => ({
          TimePeriod: { Start: day(i), End: day(i + 1) },
          Estimated: i === 13,
          Groups: [
            {
              Keys: ["Workload$payments"],
              Metrics: {
                UnblendedCost: { Amount: i < 7 ? "3" : "5", Unit: "USD" },
              },
            },
          ],
        })),
      }),
    );

    return;
  }

  if (req.url === "/Traces") {
    const start = queryEnd / 1000 - 120;
    traces++;
    assert.deepEqual(JSON.parse(text).TraceIds, [traceId]);
    res.end(
      JSON.stringify({
        Traces: [
          {
            Id: traceId,
            Segments: [
              {
                Document: JSON.stringify({
                  name: "api",
                  id: "a",
                  start_time: start,
                  end_time: start + 3,
                  subsegments: [
                    {
                      name: "auth",
                      id: "c",
                      start_time: start + 0.1,
                      end_time: start + 0.45,
                    },
                    {
                      name: "inventory",
                      id: "d",
                      start_time: start + 0.35,
                      end_time: start + 0.75,
                    },
                    {
                      name: "payments-db",
                      id: "b",
                      start_time: start + 0.5,
                      end_time: start + 2.5,
                      fault: true,
                      sql: { query: "sensitive" },
                    },
                  ],
                }),
              },
            ],
          },
        ],
      }),
    );

    return;
  }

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
    expression = JSON.parse(text).queryString;
    queryEnd = (JSON.parse(text).endTime + 1) * 1000;
    trend = text.includes("stats count");
    incident = text.includes("@logStream");
    scans++;

    if (incident) {
      started.resolve();
      await finish.promise;
    }

    res.end(JSON.stringify({ queryId: "fixture" }));
  } else if (operation === "GetQueryResults") {
    if (partial) {
      partial = false;
      res.end(JSON.stringify({ status: "Running", results: [] }));

      return;
    }

    function fields(row: Record<string, string | number>) {
      return Object.entries(row).map(([field, value]) => ({
        field,
        value: String(value),
      }));
    }

    function aggregates() {
      if (expression.includes("by category"))
        return [
          fields({
            category: "POST /checkout",
            hits: 500,
            failed: 25,
            clientErrors: 12,
          }),
          fields({
            category: "GET /cart",
            hits: 360,
            failed: 2,
            clientErrors: 3,
          }),
          fields({
            category: "GET /products",
            hits: 140,
            failed: 0,
            clientErrors: 1,
          }),
        ];

      return Array.from({ length: 30 }, (_, i) => {
        const minute = queryEnd / 60000 - 30 + i;
        const failed = i === 28 ? 5 : i > 19 ? (i % 4) + 1 : i % 3;
        const clientErrors = i % 4;

        if (expression.includes("as band"))
          return [
            42 - (i % 9),
            23 + (i % 8),
            12 + (i % 4),
            9 + (i % 3),
            6 + failed,
            failed ? 1 : 0,
          ].map((hits, band) => fields({ minute, hits, band }));

        return [
          fields({
            minute,
            hits: 100,
            failed,
            clientErrors,
            success: 100 - failed - clientErrors,
            redirected: 0,
          }),
        ];
      }).flat();
    }

    const results =
      expression.includes("httpCode") || expression.includes("as band")
        ? aggregates()
        : incident
          ? events()
          : trend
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
if test -f "$FACTORY_CODE_HOME/inline"; then
  option="--setup"
  if echo "$input" | grep -q "Continue the original CloudWatch investigation"; then option="--enabled --incident"; fi
fi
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

  const allow = panel.getByRole("switch", {
    name: "Allow CloudWatch queries in this thread",
  });

  await allow.click();
  await panel
    .getByRole("switch", {
      name: "Allow CloudWatch queries in this thread",
      checked: true,
    })
    .waitFor();
  await message.fill("call approved tool");
  await click("Send request");
  await page.locator(".aws-card").getByText("17 error matches").waitFor();
  await page.getByText("Checked tools", { exact: true }).nth(1).waitFor();
  await page.reload();
  await panel
    .getByRole("switch", {
      name: "Allow CloudWatch queries in this thread",
      checked: true,
    })
    .waitFor();
  await allow.click();
  await panel
    .getByRole("switch", {
      name: "Allow CloudWatch queries in this thread",
      checked: false,
    })
    .waitFor();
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
  await page.setViewportSize({ width: 1360, height: 875 });
  await click("Toggle right panel");
  await panel.waitFor({ state: "hidden" });
  const before = scans;
  writeFileSync(join(home, "inline"), "");
  await message.fill("Investigate in CloudWatch why checkout is slow.");
  await click("Send request");
  const setup = page.locator(".aws-inline-setup");
  await setup.waitFor();
  await page.reload();
  await setup
    .getByRole("combobox", { name: "AWS profile" })
    .selectOption("team");
  await setup.getByRole("button", { name: "Connect", exact: true }).click();
  await setup
    .getByRole("combobox", { name: "Available log groups" })
    .selectOption("/checkout");
  assert.equal(scans, before);
  await setup.getByText("Optional sources").click();
  const traceIdField = setup.getByRole("textbox", { name: "X-Ray trace ID" });
  await traceIdField.fill("invalid");
  assert(await button("Allow & investigate").isDisabled());
  await traceIdField.fill(traceId);
  await setup
    .getByRole("combobox", { name: "Metric service" })
    .selectOption("Lambda");
  assert(await button("Allow & investigate").isDisabled());
  await setup
    .getByRole("textbox", { name: "Function name" })
    .fill("checkout-api");
  await setup
    .getByRole("switch", { name: "Allow account service costs" })
    .click();
  await setup
    .getByRole("textbox", { name: "Cost allocation tag (optional)" })
    .fill("Workload");
  assert.equal(metrics + bills + traces, 0);
  await click("Allow & investigate");

  const timeout = setTimeout(
    () => started.reject(Error("Inline approval did not start a log query.")),
    7500,
  );

  await started.promise.finally(() => clearTimeout(timeout));
  await page.keyboard.press("Control+Alt+n");
  await message.fill("Unrelated draft");
  await page.reload();
  await message.getByText("Unrelated draft").waitFor();
  await click("Agent activity");
  const activity = page.getByRole("region", { name: "Agent activity" });
  await activity
    .getByRole("button", { name: /inspect available tools/i })
    .first()
    .waitFor();
  finish.resolve();
  await activity
    .getByRole("button", { name: /inspect available tools.*Open thread/i })
    .first()
    .click();
  const card = page.getByRole("article", { name: "CloudWatch investigation" });
  await card.getByText("2 error logs", { exact: true }).waitFor();
  await page.getByText("Checked tools", { exact: true }).nth(4).waitFor();
  await card.getByText("Timeout from payment", { exact: true }).waitFor();
  const analysis = page.getByRole("article", { name: "CloudWatch analysis" });
  const usage = analysis.filter({ hasText: "Workload spend" });
  await usage.getByText("Peak 27", { exact: true }).waitFor();
  await usage.getByRole("button", { name: "Change", exact: true }).click();
  await usage.getByRole("button", { name: /payments.*14/ }).waitFor();
  await usage.getByText(/Includes estimates/).waitFor();
  const traffic = analysis.filter({ hasText: "Latency distribution" });
  const waterfall = analysis.filter({ hasText: "Service dependencies" });
  await traffic
    .getByRole("button", { name: "Failure rate", exact: true })
    .click();
  await traffic.getByText("Peak 5%", { exact: true }).waitFor();

  if (process.env.AWS_PROOF) {
    await page.setViewportSize({ width: 1360, height: 1700 });
    await traffic.screenshot({ path: process.env.AWS_PROOF + "/analysis.png" });
    await waterfall.screenshot({ path: process.env.AWS_PROOF + "/traces.png" });
    await page.setViewportSize({ width: 1360, height: 875 });
  }

  await traffic
    .getByRole("slider", { name: /Latency distribution/ })
    .press("ArrowLeft");
  await traffic.getByRole("button", { name: /POST \/checkout/ }).click();
  await waterfall
    .getByRole("button", { name: /payments-db/ })
    .first()
    .click();
  await waterfall.getByText(/api → payments-db · .*500 ms/).waitFor();
  assert.equal(traces, 1);
  await traffic
    .getByRole("button", { name: "Ask about selection" })
    .last()
    .click();
  assert.match(
    await readPrompt(message),
    /cloudwatch_report.*[\s\S]*POST \/checkout/,
  );
  await message.fill("");

  if (process.env.AWS_PROOF)
    await page
      .locator(".cw-chat")
      .filter({ has: card })
      .screenshot({ path: process.env.AWS_PROOF + "/chat.png" });
  await click("Compare");
  await see("2 error logs · 1 previously");
  await card.getByRole("button", { name: /4.2 s p95/ }).click();
  await card.getByText("Payment started", { exact: true }).click();
  await click("Trace req-checkout");
  await see("+4200 ms");
  await click("Find it in code");
  assert.match(await readPrompt(message), /req-checkout/);
  await panel.waitFor({ state: "hidden" });
  await page.reload();
  await card.getByText("Timeout from payment", { exact: true }).click();
  await card.getByText("Timeout from payment", { exact: true }).first().click();
  await click("Add to draft");
  assert.doesNotMatch(await readPrompt(message), /sensitive/);
  await click("All patterns");
  await message.fill("");
  await page.setViewportSize({ width: 375, height: 950 });
  assert(await card.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));

  if (process.env.AWS_PROOF)
    await page
      .locator(".cw-chat")
      .filter({ has: card })
      .screenshot({ path: process.env.AWS_PROOF + "/mobile.png" });
  await traffic.getByText("Latency distribution").waitFor();
  assert(await traffic.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
  assert.equal(scans, before + 4);
  await click("Manage CloudWatch connection");
  await panel
    .getByRole("switch", {
      name: "Allow CloudWatch queries in this thread",
      checked: true,
    })
    .click();
  await panel
    .getByRole("switch", {
      name: "Allow CloudWatch queries in this thread",
      checked: false,
    })
    .waitFor();
  await click("Toggle right panel");
  await card.getByText(/Log details expired/).waitFor();
  await page.reload();
  await card.getByText(/Log details expired/).waitFor();
  await analysis
    .first()
    .getByText(/report expired/)
    .waitFor();
  assert.equal(scans, before + 4);
  assert.equal(traces, 1);
  assert.equal(metrics, 1);
  assert.equal(bills, 1);
  assert.deepEqual(errors, []);
  console.log(
    "CloudWatch setup, background investigation, charts, follow-ups, access revocation and manual queries passed.",
  );
} catch (error) {
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  await captureFailure(browser);
  throw error;
} finally {
  finish.resolve();
  aws.close();
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
