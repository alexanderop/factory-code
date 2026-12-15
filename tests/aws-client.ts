import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";

const args = process.argv.slice(2);

function option(key: string) {
  const value = args.find((arg) =>
    arg.startsWith("mcp_servers.factory_code." + key + "="),
  );

  assert(value);

  return JSON.parse(value.slice(value.indexOf("=") + 1));
}

const client = new Client({ name: "aws-journey", version: "1" });

try {
  await client.connect(
    new StdioClientTransport({
      command: option("command"),
      args: option("args"),
    }),
  );
  const name = "cloudwatch_investigate";
  const granted = (await client.listTools()).tools.some((t) => t.name === name);
  assert.equal(granted, process.argv.includes("--enabled"));

  if (process.argv.includes("--setup")) {
    const reply = await client.callTool({
      name: "cloudwatch_status",
      arguments: {},
    });

    assert(!reply.isError, JSON.stringify(reply.content));
    assert.match(JSON.stringify(reply.content), /setup opened/);
  }

  if (process.argv.includes("--incident")) {
    const result = await client.callTool({
      name,
      arguments: { mode: "Incident", minutes: 30 },
    });

    assert(!result.isError, JSON.stringify(result.content));
    assert(Array.isArray(result.content));
    const [item] = result.content;
    assert(item.type === "text");
    const report = JSON.parse(item.text);
    assert.equal(report.errors, 2);
    assert.equal(report.previousErrors, 1);
    assert.equal(report.peak.p95Ms, 4200);

    const trace = await client.callTool({
      name: "cloudwatch_read",
      arguments: { snapshotId: report.snapshotId, requestId: "req-checkout" },
    });

    assert(!trace.isError);
    assert.match(JSON.stringify(trace.content), /Payment started/);
    assert.doesNotMatch(JSON.stringify(trace.content), /sensitive/);
  } else if (granted) {
    const result = await client.callTool({
      name,
      arguments: { mode: "Trend", minutes: 15 },
    });

    assert(!result.isError, JSON.stringify(result.content));
    assert.match(JSON.stringify(result.content), /checkout/);
  }
} finally {
  await client.close();
}
