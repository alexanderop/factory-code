import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";

const args = process.argv.slice(3);
const home = process.env.FACTORY_CODE_HOME!;

function option(key: string) {
  const value = args.find((s) =>
    s.startsWith("mcp_servers.factory_code." + key + "="),
  );

  assert(value);

  return JSON.parse(value.slice(value.indexOf("=") + 1));
}

const turn = process.argv[2];
const client = new Client({ name: "context-test", version: "1" });

try {
  await client.connect(
    new StdioClientTransport({
      command: option("command"),
      args: option("args"),
    }),
  );
  const tools = await client.listTools();
  assert.equal(
    tools.tools.some((t) => t.name === "read_thread"),
    turn === "1" || turn === "2" || turn === "history",
  );

  if (turn === "1") {
    const invalid = await client.callTool({
      name: "link_pull_request",
      arguments: { url: "https://other.invalid/example/demo/pull/42" },
    });

    assert(invalid.isError);

    const linked = await client.callTool({
      name: "link_pull_request",
      arguments: { url: "https://github.com/acme/agent/pull/90" },
    });

    assert(!linked.isError);

    const offer = await client.callTool({
      name: "watch_pull_request",
      arguments: { url: "https://github.com/acme/agent/pull/90" },
    });

    assert(!offer.isError);
    assert(tools.tools.some((t) => t.name === "unwatch_pull_request"));
  }

  if (turn === "history") {
    const id = process.env.HISTORY_ID;
    assert(id);

    const page = async (args: { item?: number; offset?: number }) => {
      const result = await client.callTool({
        name: "read_thread",
        arguments: { id, ...args },
      });

      assert(!result.isError && Array.isArray(result.content));

      return JSON.parse(result.content[0].text);
    };

    const first = await page({ item: 3 });
    assert.match(first.text, /Earlier reply starts/);
    const next = await page({ offset: first.nextOffset });
    assert.match(next.text, /Missing middle recovered/);
    assert.doesNotMatch(
      first.text + next.text,
      /Private build output|private command/,
    );

    const outside = await client.callTool({
      name: "read_thread",
      arguments: { id: "unrelated" },
    });

    assert(outside.isError);
  }

  if (turn === "stop-watch") {
    const stopped = await client.callTool({
      name: "unwatch_pull_request",
      arguments: { url: "https://github.com/acme/demo/pull/7" },
    });

    assert(!stopped.isError);
  }

  if (turn === "1" || turn === "2") {
    const prompt = readFileSync(join(home, "message-" + turn), "utf8");
    const id = /@thread\(([\w-]+)\)/.exec(prompt)?.[1];
    assert(id);

    const result = await client.callTool({
      name: "read_thread",
      arguments: { id },
    });

    assert(Array.isArray(result.content));
    const body = JSON.parse(result.content[0].text);
    assert.equal(body.id, id);
    assert.equal(body.title, "Prior work");
    assert.match(body.text, /Earlier private reply/);
    assert.equal(body.nextOffset, null);

    const denied = await client.callTool({
      name: "read_thread",
      arguments: { id: "another-id" },
    });

    assert(denied.isError);
  }

  console.log(
    JSON.stringify({
      type: "item.completed",
      item: {
        type: "agent_message",
        text: turn === "3" ? "No thread tool" : "Scoped read " + turn,
      },
    }),
  );
} finally {
  await client.close();
}
