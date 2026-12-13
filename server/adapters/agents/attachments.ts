import { lstatSync, mkdtempSync, readFileSync, rmSync, watch } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Schema } from "effect";
import {
  HtmlCard,
  Proposal,
  type DesignScope,
} from "../../../shared/contracts.ts";
import { checked } from "../../domain/cards.ts";

const decode = Schema.decodeUnknownSync(Schema.Union([HtmlCard, Proposal]));

// One inbox per provider invocation. Only complete, validated cards become events.
export function attachments(
  cwd: string,
  progress: (text: string, card?: HtmlCard, proposal?: Proposal) => void,
  target: string,
  scope: DesignScope,
) {
  const dir = mkdtempSync(join(tmpdir(), "factory-code-html-"));
  const command = process.execPath;

  const args = [
    resolve(import.meta.dirname, "agent-tools.ts"),
    cwd,
    dir,
    target,
    scope,
  ];

  let index = 0;

  function collect() {
    while (index < 5) {
      const path = join(dir, index + ".json");

      try {
        const stat = lstatSync(path, { throwIfNoEntry: false });

        if (!stat) return;
        index++;

        if (!stat.isFile() || stat.size > 1600000)
          throw Error("Invalid attachment");
        const value = decode(JSON.parse(readFileSync(path, "utf8")));

        if ("scope" in value) {
          if (
            value.scope !== scope ||
            Buffer.byteLength(value.source) > 262144 ||
            value.summary.length > 400
          )
            throw Error("Invalid proposal");
          progress(value.summary, undefined, value);
        } else progress(value.title, checked(value));
      } catch {
        progress("Could not load agent attachment.");

        return;
      }
    }
  }

  const watcher = watch(dir, collect);
  watcher.on("error", () => watcher.close());

  return {
    codex: [
      "-c",
      "mcp_servers.factory_code.command=" + JSON.stringify(command),
      "-c",
      "mcp_servers.factory_code.args=" + JSON.stringify(args),
    ],
    claude: [
      "--mcp-config",
      JSON.stringify({ mcpServers: { factory_code: { command, args } } }),
      "--allowedTools",
      "mcp__factory_code__html_preview",
      "mcp__factory_code__html_render",
      "mcp__factory_code__factory_inspect",
      "mcp__factory_code__factory_propose",
    ],
    close() {
      watcher.close();

      try {
        collect();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
