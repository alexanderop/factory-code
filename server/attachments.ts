import { lstatSync, mkdtempSync, readFileSync, rmSync, watch } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Schema } from "effect";
import { HtmlCard } from "../src/contracts.ts";
import { checked } from "./html.ts";

const decode = Schema.decodeUnknownSync(HtmlCard);

// One inbox per provider invocation. Only complete, validated cards become events.
export function attachments(
  cwd: string,
  progress: (text: string, card?: HtmlCard) => void,
) {
  const dir = mkdtempSync(join(tmpdir(), "factory-code-html-"));
  const command = process.execPath;
  const args = [resolve(import.meta.dirname, "html-tools.ts"), cwd, dir];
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
        const card = checked(decode(JSON.parse(readFileSync(path, "utf8"))));
        progress(card.title, card);
      } catch {
        progress("Could not load HTML attachment.");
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
