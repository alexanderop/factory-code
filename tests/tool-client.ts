import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { writeFileSync, symlinkSync } from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";

// Read exactly the tool registration options received by the CLI fixture.
const argv = process.argv.slice(2);
const claude = argv.includes("--mcp-config");
function option(key: string) {
  const pair = argv.find((value) =>
    value.startsWith("mcp_servers.factory_code." + key + "="),
  );
  assert(pair);
  return JSON.parse(pair.slice(pair.indexOf("=") + 1));
}
const config = claude
  ? JSON.parse(argv[argv.indexOf("--mcp-config") + 1]).mcpServers.factory_code
  : { command: option("command"), args: option("args") };
const client = new Client({ name: "fixture", version: "1" });
try {
  await client.connect(new StdioClientTransport(config));
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.deepEqual(names.sort(), ["html_preview", "html_render"]);
  const html =
    '<button onclick="this.textContent=42">Compute</button><script>console.log("ready")</script>';
  if (claude) {
    const rendered = await client.callTool({
      name: "html_render",
      arguments: { title: "Claude widget", html, height: 110 },
    });
    assert(!rendered.isError);
  } else {
    writeFileSync("widget.html", html);
    symlinkSync(join(import.meta.dirname, "../index.html"), "outside.html");
    const denied = await client.callTool({
      name: "html_render",
      arguments: { title: "Outside", path: "outside.html" },
    });
    assert(denied.isError);
    const preview = await client.callTool({
      name: "html_preview",
      arguments: { path: "widget.html", width: 390 },
    });
    assert(!preview.isError, JSON.stringify(preview.content).slice(0, 800));
    assert(Array.isArray(preview.content));
    assert.match(preview.content[0].text, /ready/);
    assert.equal(preview.content[1].mimeType, "image/png");
    const rendered = await client.callTool({
      name: "html_render",
      arguments: { title: "Codex widget" },
    });
    assert(!rendered.isError);
  }
} finally {
  await client.close();
}
