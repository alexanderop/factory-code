import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";

const args = process.argv.slice(2);
const home = process.env.FACTORY_CODE_HOME!;

function option(key: string) {
  const value = args.find((s) =>
    s.startsWith("mcp_servers.factory_code." + key + "="),
  );

  assert(value);

  return JSON.parse(value.slice(value.indexOf("=") + 1));
}

const client = new Client({ name: "issue-test", version: "1" });

try {
  await client.connect(
    new StdioClientTransport({
      command: option("command"),
      args: option("args"),
    }),
  );
  const input = readFileSync(join(home, "last-message"), "utf8");
  assert.match(input, /link_issue/);

  if (input.includes("WEB-93")) {
    const result = await client.callTool({
      name: "link_issue",
      arguments: {
        url: "https://linear.app/store/issue/WEB-93/focus",
        snapshot: {
          title: "Keyboard navigation",
          description: "Restore focus after closing the picker.",
        },
      },
    });

    assert(!result.isError);
  }

  if (input.includes("PAY-482")) {
    const result = await client.callTool({
      name: "link_issue",
      arguments: {
        url: "https://store.atlassian.net/browse/PAY-482",
        snapshot: {
          title: "Prevent duplicate charges",
          status: "In progress",
          assignee: "Mina",
          priority: "High",
          description:
            "When checkout is slow, a second click can submit an order twice.\n\n**Acceptance criteria**\n\n- Disable Pay until checkout finishes.\n- Allow retries on failure.",
          comments: [{ author: "Sam", body: "Try on mobile." }],
        },
      },
    });

    assert(!result.isError);
  }
} finally {
  await client.close();
}
