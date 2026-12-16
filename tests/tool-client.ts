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

const guidance = claude
  ? argv[argv.indexOf("--append-system-prompt") + 1]
  : JSON.parse(
      argv
        .find((value) => value.startsWith("developer_instructions="))!
        .slice("developer_instructions=".length),
    );

assert.match(guidance, /You are running inside Factory Code/);

assert.match(guidance, /add_project/);

assert.doesNotMatch(
  guidance,
  /first request|Local rules win|runs tests before review/,
);

if (!claude) assert.match(guidance, /Skill setup-factory/);

const client = new Client({ name: "fixture", version: "1" });

try {
  await client.connect(new StdioClientTransport(config));
  const names = (await client.listTools()).tools.map((t) => t.name);

  if (!argv.includes("--prototype-test"))
    assert.deepEqual(names.sort(), [
      "add_project",
      "ask_user",
      "factory_inspect",
      "factory_propose",
      "group_thread",
      "html_preview",
      "html_render",
      "link_issue",
      "link_pull_request",
      "request_worktree",
      "unwatch_pull_request",
      "watch_pull_request",
    ]);

  if (argv.includes("--prototype-test")) {
    const revision = argv.includes("--revision");
    const styled = argv.includes("--styled");
    assert.match(guidance, /prototype a UI/);
    assert.equal(names.includes("design_context"), styled);
    assert.equal(names.includes("html_read"), revision || styled);
    let html = '<button onclick="this.textContent=42">Compute</button>';

    if (revision || styled) {
      assert.match(guidance, /html_read/);
      const index = await client.callTool({ name: "html_read", arguments: {} });
      assert(Array.isArray(index.content));
      const cards = JSON.parse(index.content[0].text);
      assert.equal(cards.length, styled ? 2 : 1);
      assert.equal(cards[0].title, "Calculator");

      const source = await client.callTool({
        name: "html_read",
        arguments: { index: cards.length },
      });

      assert(Array.isArray(source.content));
      html = JSON.parse(source.content[0].text).html;
      assert(html.includes(styled ? "Calculate" : "Compute"));
      assert(
        (await client.callTool({ name: "html_read", arguments: { index: 99 } }))
          .isError,
      );
      html = html.replace("Compute", "Calculate");
    }

    if (styled) {
      const overview = await client.callTool({
        name: "design_context",
        arguments: {},
      });

      assert(Array.isArray(overview.content));
      const data = JSON.parse(overview.content[0].text);
      assert.equal(data.guidance, "Always use a single primary action.");
      assert.deepEqual(data.tokens, [["--action", "#123456"]]);
      html =
        "<style>button{background:" + data.tokens[0][1] + "}</style>" + html;
    }

    const preview = await client.callTool({
      name: "html_preview",
      arguments: { html, width: 390, appearance: "light" },
    });

    assert(!preview.isError && Array.isArray(preview.content));
    assert.equal(preview.content[1].mimeType, "image/png");

    const rendered = await client.callTool({
      name: "html_render",
      arguments: {
        title: styled
          ? "Branded calculator"
          : revision
            ? "Revised calculator"
            : "Calculator",
      },
    });

    assert(!rendered.isError);
  } else if (argv.includes("--design-test")) {
    const result = await client.callTool({
      name: "factory_inspect",
      arguments: {},
    });

    assert(Array.isArray(result.content));
    assert(!result.isError, JSON.stringify(result.content));

    const { scope, creating, revision, source, setupInstructions } = JSON.parse(
      result.content[0].text,
    );

    assert.equal(scope, claude ? "global" : "project");
    assert.equal(creating, !claude);

    if (claude) {
      assert(argv.includes("--disallowedTools"));
      assert.doesNotMatch(guidance, /setup-factory/);
      assert.equal(setupInstructions, undefined);
    } else {
      assert(argv.includes("read-only"));
      assert.match(setupInstructions, /Set up a project factory/);
      assert.match(setupInstructions, /factory_propose/);
    }

    const propose = (yaml: string) =>
      client.callTool({
        name: "factory_propose",
        arguments: {
          revision,
          source: yaml,
          summary: "Update " + scope + " blueprint",
        },
      });

    const rejected = await propose(
      source.replace("to: implement", "to: nonexistent"),
    );

    assert(rejected.isError);

    const valid = await propose(
      source.replace("name: Shared workflow", "name: Designed " + scope),
    );

    assert(!valid.isError, JSON.stringify(valid.content));
  } else {
    const html =
      '<button onclick="this.textContent=42">Compute</button><script>console.log("ready")</script>';

    if (claude) {
      const rendered = await client.callTool({
        name: "html_render",
        arguments: { title: "Claude widget", html, height: 110 },
      });

      assert(!rendered.isError);
    } else {
      assert(
        (
          await client.callTool({
            name: "add_project",
            arguments: {
              mode: "clone",
              name: "bad",
              source: "https://user:token@example.org/repo",
            },
          })
        ).isError,
      );
      assert(
        !(
          await client.callTool({
            name: "add_project",
            arguments: { mode: "new", name: "agent-project" },
          })
        ).isError,
      );
      assert(
        !(
          await client.callTool({
            name: "request_worktree",
            arguments: { task: "Check isolated build" },
          })
        ).isError,
      );
      assert(
        !(
          await client.callTool({
            name: "group_thread",
            arguments: { name: "Widget tasks" },
          })
        ).isError,
      );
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
  }
} finally {
  await client.close();
}
