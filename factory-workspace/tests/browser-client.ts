import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { previewNames } from "../server/adapters/browser/names.ts";

const args = process.argv.slice(2);
const home = process.env.FACTORY_CODE_HOME!;

function option(key: string) {
  const value = args.find((s) =>
    s.startsWith("mcp_servers.factory_code." + key + "="),
  );

  assert(value);

  return JSON.parse(value.slice(value.indexOf("=") + 1));
}

async function gate(key: string) {
  writeFileSync(join(home, key), "ready");

  for (let i = 0; i < 300; i++) {
    if (existsSync(join(home, key + "-go"))) return;
    await delay(50);
  }

  assert.fail("Timed out waiting for " + key);
}

const client = new Client({ name: "browser-test", version: "1" });

try {
  await client.connect(
    new StdioClientTransport({
      command: option("command"),
      args: option("args"),
    }),
  );
  const names = (await client.listTools()).tools.map((t) => t.name);

  const call = async (
    name: string,
    input: Record<string, string> = {},
    error = false,
  ) => {
    const result = await client.callTool({ name, arguments: input });
    assert(Array.isArray(result.content));
    assert.equal(
      !!result.isError,
      error,
      JSON.stringify(result.content).slice(0, 200),
    );

    return result.content;
  };

  if (!existsSync(join(home, "enabled"))) {
    assert(!names.some((n) => n.startsWith("preview_")));
    console.log(
      JSON.stringify({
        type: "item.completed",
        item: { type: "agent_message", text: "Browser tools off" },
      }),
    );
  } else {
    for (const name of previewNames) assert(names.includes(name), name);
    const status = await call("preview_status");
    const { info } = JSON.parse(status[0].text);
    const tab = info.active;
    assert.equal(info.tabs.length, 1);
    assert.equal(info.tabs[0].title, "Playground");
    await call("preview_fill", {
      tab,
      role: "textbox",
      name: "Name",
      value: "Agent",
    });
    await call("preview_click", { tab, role: "button", name: "Greet" });
    assert.match(
      (await call("preview_snapshot", { tab }))[0].text,
      /Hello Agent/,
    );
    const screenshot = await call("preview_screenshot", { tab });
    assert.equal(screenshot[1].mimeType, "image/png");
    await gate("take");
    await call("preview_press", { tab, key: "Enter" }, true);
    await gate("resume");
    await call("preview_snapshot", { tab });
    await gate("revoke");
    await call("preview_snapshot", { tab }, true);
    console.log(
      JSON.stringify({
        type: "item.completed",
        item: { type: "agent_message", text: "Agent browser access verified" },
      }),
    );
  }

  console.log(JSON.stringify({ type: "turn.completed" }));
} finally {
  await client.close();
}
