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

    const visuals = await client.callTool({
      name: "cloudwatch_visualize",
      arguments: { views: ["Traffic", "Latency", "Endpoints"] },
    });

    assert(!visuals.isError, JSON.stringify(visuals.content));
    assert(Array.isArray(visuals.content));
    const data = JSON.parse(visuals.content[0].text);
    assert.equal(data.plots[0].rows[1].values[28], 5);
    assert.equal(data.plots[1].rows[5].values[28], 1);
    assert.equal(data.plots[2].rows[0].label, "POST /checkout");

    const cached = await client.callTool({
      name: "cloudwatch_report",
      arguments: { id: data.id },
    });

    assert.deepEqual(cached.content, visuals.content);

    const spans = await client.callTool({
      name: "cloudwatch_visualize",
      arguments: { views: ["Trace", "Dependencies"] },
    });

    assert.match(JSON.stringify(spans.content), /payments-db/);
    assert.doesNotMatch(JSON.stringify(spans.content), /sensitive/);

    const usage = await client.callTool({
      name: "cloudwatch_visualize",
      arguments: { views: ["Infrastructure", "Costs"] },
    });

    assert.match(JSON.stringify(usage.content), /checkout-api/);
    assert.match(JSON.stringify(usage.content), /payments/);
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
