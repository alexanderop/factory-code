import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "playwright";
import { readPrompt } from "./rich-composer.ts";

const home = mkdtempSync(join(tmpdir(), "factory-aws-local-"));
const group = "/production/checkout-api";
const region = "eu-central-1";
const end = (Math.floor(Date.now() / 60000) - 2) * 60000;
const start = end - 30 * 60000;
const peak = new Date(start + 19 * 60000).toISOString().slice(11, 16);

// Inherit no profiles, AWS endpoints, credential providers or application settings.
const env = {
  HOME: home,
  PATH: home + ":" + process.env.PATH,
  AWS_CONFIG_FILE: join(home, "config"),
  AWS_SHARED_CREDENTIALS_FILE: join(home, "credentials"),
  AWS_EC2_METADATA_DISABLED: "true",
  AWS_PAGER: "",
  FACTORY_CODE_HOME: home,
  FACTORY_CODE_PORT: "0",
};

const moto = spawn("moto_server", ["-H", "127.0.0.1", "-p", "0"], {
  env,
  stdio: ["ignore", "ignore", "pipe"],
});

async function ready() {
  const lines = createInterface({ input: moto.stderr });

  for await (const line of lines) {
    const endpoint = /Running on (http:\/\/127\.0\.0\.1:\d+)/.exec(line)?.[1];

    if (endpoint) return endpoint;
  }

  throw Error("Moto failed to start");
}

function seed(endpoint: string) {
  function profile(name: string, ...args: string[]) {
    return execFileSync(
      "aws",
      [
        "--endpoint-url",
        endpoint,
        "--profile",
        name,
        "--output",
        "json",
        ...args,
      ],
      {
        env: {
          ...env,
          AWS_ENDPOINT_URL: endpoint,
          AWS_ENDPOINT_URL_STS: endpoint,
        },
        encoding: "utf8",
        timeout: 15000,
      },
    );
  }

  const aws = (...args: string[]) => profile("incident", ...args);
  aws("configure", "set", "region", region);
  aws("configure", "set", "aws_access_key_id", "testing");
  aws("configure", "set", "aws_secret_access_key", "testing");
  const account = JSON.parse(aws("sts", "get-caller-identity")).Account;
  assert.equal(account, "123456789012");
  const role = "arn:aws:iam::123456789012:role/Observer";
  aws(
    "iam",
    "create-role",
    "--role-name",
    "Observer",
    "--assume-role-policy-document",
    JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { AWS: "arn:aws:iam::123456789012:root" },
          Action: "sts:AssumeRole",
        },
      ],
    }),
  );

  for (const [key, value] of Object.entries({
    source_profile: "incident",
    region,
    role_arn: role,
  })) {
    profile("observer", "configure", "set", key, value);
  }

  const assumed = JSON.parse(profile("observer", "sts", "get-caller-identity"));
  assert.match(assumed.Arn, /assumed-role\/Observer\//);
  const target = ["--log-group-name", group];
  aws("logs", "create-log-group", ...target);

  for (const stream of ["checkout/api-a", "checkout/api-b"]) {
    const args = [...target, "--log-stream-name", stream];
    aws("logs", "create-log-stream", ...args);
    const events = [];

    // Two half-hour windows, with decoys outside both ends.
    for (let i = -31; i <= 30; i++) {
      const burst = [1, 3, 7, 12, 8, 4, 2][i - 16] ?? 0;
      const errors = burst || (i % 9 === 0 ? 1 : 0);
      const n = 4 + Math.abs((i * 7) % 4) + errors + (i === 19 ? 3 : 0);

      for (let j = 0; j < n; j++) {
        const error = j < errors;
        const warn = j === errors && i % 3 === 0;

        const errorType =
          burst && j % 4 !== 3
            ? "PaymentTimeout"
            : burst
              ? "PoolExhausted"
              : "CartConflict";

        events.push({
          timestamp:
            start + i * 60000 + j * 1400 + (stream.endsWith("a") ? 100 : 600),
          message: JSON.stringify({
            level: error ? "ERROR" : warn ? "WARN" : "INFO",
            requestId:
              i === 19 && j === 0
                ? "req-checkout-42"
                : "req-" + stream.at(-1) + "-" + i + "-" + j,
            message: error
              ? {
                  PaymentTimeout: "Payment gateway timed out",
                  PoolExhausted: "Connection limit reached",
                  CartConflict: "Cart version changed",
                }[errorType]
              : warn
                ? "Retrying payment"
                : "Checkout complete",
            errorType: error ? errorType : undefined,
            durationMs: error ? 1800 + j * 101 : 58 + j * 9,
            statusCode: error ? 503 : 200,
          }),
        });
      }
    }

    const file = join(home, "events.json");
    writeFileSync(file, JSON.stringify(events));
    aws("logs", "put-log-events", ...args, "--log-events", "file://" + file);
  }

  // Verify against the independent raw CloudWatch Logs API, not our query or classifier.
  const current = JSON.parse(
    aws(
      "logs",
      "filter-log-events",
      ...target,
      "--start-time",
      String(start),
      "--end-time",
      String(end - 1),
    ),
  ).events;

  const count = current.filter(
    (e: { message: string }) => JSON.parse(e.message).level === "ERROR",
  ).length;

  assert.equal(count, 80);

  return { count, total: current.length, account };
}

async function journey(endpoint: string) {
  const { count, total, account } = seed(endpoint);
  const repo = join(home, "checkout");
  mkdirSync(repo);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo, env });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Demo",
      "-c",
      "user.email=demo@example.org",
      "commit",
      "--allow-empty",
      "-m",
      "Initial",
    ],
    { cwd: repo, env },
  );
  writeFileSync(
    join(home, "codex"),
    `#!/bin/sh
case "$1" in debug|--help|app-server) exit 0;; esac
cat >/dev/null
echo '{"type":"item.completed","item":{"type":"agent_message","text":"Ready to investigate"}}'
echo '{"type":"turn.completed"}'
`,
    { mode: 0o755 },
  );
  const browser = await chromium.launch();

  const server = spawn(process.execPath, ["server/main.ts"], {
    env: {
      ...env,
      AWS_ENDPOINT_URL: endpoint,
      AWS_ENDPOINT_URL_STS: endpoint,
      AWS_ENDPOINT_URL_CLOUDWATCH_LOGS: endpoint,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });

  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });

  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(7500);

  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();

  const see = (name: string) =>
    page.getByText(name, { exact: true }).first().waitFor();

  const panel = page.getByRole("tabpanel", { name: "CloudWatch" });
  const message = page.getByRole("textbox", { name: "Message", exact: true });

  try {
    const [output] = await once(server.stdout, "data");
    await page.goto(output.toString().trim().split(" ").at(-1));
    await page.getByRole("button", { name: "Add project" }).first().click();
    await page.getByRole("textbox", { name: "~/Projects/my-app" }).fill(repo);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Add project", exact: true })
      .click();
    await message.fill("Investigate checkout");
    await click("Send request");
    await see("Ready to investigate");
    await click("Toggle right panel");
    await click("CloudWatch");
    assert.equal(
      await panel.getByLabel("AWS profile").inputValue(),
      "incident",
    );
    assert.equal(
      await panel.getByLabel("Region", { exact: true }).inputValue(),
      region,
    );
    await click("Connect");
    await see("Account " + account);
    await panel
      .getByLabel("Window end in UTC")
      .fill(new Date(end).toISOString().slice(0, 16));
    await click("Analyze incident");
    await see("Log events · " + total);
    await see("+" + (count - 6) + " vs previous");
    await panel.screenshot({ path: "test-results/aws-local/sidebar.png" });
    await click("Maximize right panel");
    await page.mouse.move(0, 0);
    await panel.screenshot({ path: "test-results/aws-local/panel.png" });
    await click("Peak · 24 errors at " + peak);
    await see("Log events · 24");
    await page.mouse.move(0, 0);
    await panel.screenshot({ path: "test-results/aws-local/peak.png" });
    await click("Clear filters");
    await panel.evaluate((n) => {
      n.scrollTop = 0;
    });
    await click("Restore right panel");

    for (const mode of ["Line", "Bars", "Area"]) await click(mode);
    await panel
      .getByRole("button", { name: peak + " UTC · 40 events · 24 errors" })
      .click();
    await see("Log events · 40");
    await click("Peak · 24 errors at " + peak);
    await see("Log events · 24");
    await click("Clear filters");
    await click("Error " + count);
    await see("Log events · " + count);
    await click("Clear filters");
    await panel.getByRole("button", { name: /PaymentTimeout/ }).click();
    await see("Log events · 60");
    await panel.getByLabel("Search incident logs").fill("req-checkout-42");
    await see("Log events · 2");
    await panel
      .getByText("Payment gateway timed out", { exact: true })
      .first()
      .click();
    await click("Trace req-checkout-42");
    await see("Log events · 2");
    await click("Investigate with agent");
    const prompt = await readPrompt(message);
    assert(
      prompt.includes(group) &&
        prompt.includes("req-checkout-42") &&
        prompt.includes(count + " errors in " + total),
    );
    await page.setViewportSize({ width: 375, height: 720 });
    await click("Toggle right panel");
    await panel.getByLabel("AWS profile").selectOption("observer");
    await click("Connect");
    await panel.getByText(/assumed-role\/Observer\//).waitFor();
    await see("Account " + account);
    await panel
      .getByLabel("Window end in UTC")
      .fill(new Date(end).toISOString().slice(0, 16));
    await click("Analyze incident");
    await see("Log events · " + total);
    await panel.evaluate((n) => {
      n.scrollTop = 0;
    });
    await panel.screenshot({ path: "test-results/aws-local/mobile.png" });
    assert(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
    assert.deepEqual(errors, []);
    console.log(
      "CLI, Moto, SDK and incident UI agree on " +
        total +
        " events, " +
        count +
        " errors and a 24-error peak with both static and assumed-role profiles.",
    );
  } catch (e) {
    console.log((await page.locator("body").innerText()).slice(-900), errors);
    throw e;
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }

    await browser.close();
  }
}

try {
  await journey(await ready());
} finally {
  if (moto.exitCode === null) {
    moto.kill();
    await once(moto, "exit");
  }

  rmSync(home, { recursive: true, force: true });
}
