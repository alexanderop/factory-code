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

  if (granted) {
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
