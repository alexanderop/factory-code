import { stripVTControlCharacters } from "node:util";
import { Predicate, Schema as S } from "effect";
import type { Detail, ToolActivity } from "../../../shared/activity.ts";

const string = S.optionalKey(S.NullOr(S.String));

const inputSchema = S.Struct({
  command: string,
  file_path: string,
  path: string,
  pattern: string,
  query: string,
  description: string,
  url: string,
  glob: string,
  selector: string,
});

const isInput = S.is(inputSchema);

const blocks = S.Array(S.Struct({ type: S.String, text: string }));
const isBlocks = S.is(blocks);

export const part = S.Struct({
  type: S.String,
  id: string,
  name: string,
  text: string,
  input: S.optionalKey(S.Unknown),
  content: S.optionalKey(S.Unknown),
  tool_use_id: string,
  is_error: S.optionalKey(S.Boolean),
});

export const item = S.Struct({
  type: S.String,
  id: string,
  text: string,
  phase: string,
  command: string,
  aggregated_output: string,
  status: string,
  exit_code: S.optionalKey(S.NullOr(S.Int)),
  server: string,
  tool: string,
  arguments: S.optionalKey(S.Unknown),
  query: string,
  error: S.optionalKey(S.NullOr(S.Struct({ message: string }))),
  result: S.optionalKey(
    S.NullOr(S.Struct({ content: S.optionalKey(S.Unknown) })),
  ),
  changes: S.optionalKey(S.Array(S.Struct({ path: S.String, kind: string }))),
});

export function clean(value: string) {
  return stripVTControlCharacters(value)
    .replace(
      /-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g,
      "[private key omitted]",
    )
    .replace(/(https?:\/\/)[^\s/]+@/gi, "$1[redacted]@")
    .replace(/(https?:\/\/[^\s?#]+)\?[^\s]+/gi, "$1?[redacted]")
    .replace(/(?:bearer|basic)\s+[\w.+/=-]+/gi, "[authorization omitted]")
    .replace(
      /\b(?:sk-[\w-]{10,}|gh[pousr]_[\w-]{10,}|github_pat_[\w-]{10,}|AKIA[A-Z0-9]{16})\b/g,
      "[redacted]",
    )
    .replace(
      /((?:\b[\w-]{0,80}(?:token|authorization|cookie|secret|password|api[_-]?key)|--password)["']?(?:[ \t]*[:=][ \t]*|[ \t]+))(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,
      "$1[redacted]",
    );
}

function output({ content: value }: typeof part.Type) {
  if (Predicate.isString(value)) return value;

  return isBlocks(value)
    ? value
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
    : "";
}

const labels = new Map([
  ["file_change", "Edited files"],
  ["web_search", "Web search"],
  ["command_execution", "Running a command"],
]);

const editing = new Set([
  "Edit",
  "Write",
  "MultiEdit",
  "NotebookEdit",
  "file_change",
]);

const searches = new Set(["Grep", "Glob", "WebSearch", "web_search"]);

function kind(name: string): ToolActivity["kind"] {
  if (["Bash", "PowerShell", "command_execution"].includes(name))
    return "command";

  if (editing.has(name)) return "edit";

  if (searches.has(name)) return "search";

  return "tool";
}

function fields(data: typeof inputSchema.Type) {
  return [
    data.command,
    data.file_path,
    data.path,
    data.query,
    data.pattern,
    data.glob,
    data.url,
    data.selector,
    data.description,
  ]
    .filter(Boolean)
    .join("\n");
}

// Keep raw data out of the serializable activity and all agent handoffs.
export const toolPackets = new WeakMap<ToolActivity, unknown>();

// Only project selected text fields. Do not copy raw CLI packets, file reads,
// browser snapshots, agent context, binary responses or arbitrary MCP payloads.
export function toolStream(
  report: (line: string, detail: Detail) => void,
  cwd: string,
  details: boolean,
) {
  const calls = new Map<string, ToolActivity>();
  const lastUpdate = new Map<string, number>();
  let liveBudget = 96000;
  let finalBudget = 192000;
  let count = 0;
  let missing = 0;

  function paths(files: readonly string[]) {
    return files
      .slice(0, 24)
      .map((f) =>
        clean(
          cwd && f.startsWith(cwd + "/") ? f.slice(cwd.length + 1) : f,
        ).slice(0, 512),
      );
  }

  function begin(
    id: string,
    name: string,
    input: string,
    files: readonly string[],
    title = name,
  ): ToolActivity | undefined {
    const known = calls.get(id);

    if (known)
      return details
        ? {
            ...known,
            input: known.input || clean(input).slice(0, 1600),
            files: known.files.length ? known.files : paths(files),
          }
        : known;

    if (count++ >= 80) return;

    const tool: ToolActivity = {
      id: crypto.randomUUID(),
      kind: kind(name),
      name: clean(title).slice(0, 120),
      started: Date.now(),
      input: details ? clean(input).slice(0, 1600) : "",
      files: details ? paths(files) : [],
      output: "",
      status: "running",
      clipped: false,
      exit: null,
    };

    calls.set(id, tool);

    return tool;
  }

  function record(
    id: string,
    call: ToolActivity,
    status: ToolActivity["status"],
    text = "",
    exit: number | null = null,
    packet?: typeof item.Type | typeof part.Type,
  ) {
    const live = status === "running";
    const now = Date.now();
    const previous = lastUpdate.get(id);

    if (
      previous !== undefined &&
      live &&
      ((call.output && now - previous < 300) || liveBudget <= 0)
    )
      return;

    if (call.status !== "running") return;

    const limit = live
      ? Math.min(liveBudget, 4096)
      : Math.min(finalBudget, 12000);

    const safe = details && text ? clean(text) : call.output;
    const retained = limit > 0 ? safe.slice(-limit) : "";

    const next = {
      ...call,
      status,
      exit,
      output: retained,
      clipped: safe.length > limit || (!text && call.clipped),
    };

    if (live && previous !== undefined && retained === call.output) return;

    if (live) liveBudget -= Math.max(300, retained.length);
    else finalBudget -= retained.length;
    calls.set(id, next);
    lastUpdate.set(id, now);

    if (
      details &&
      process.env.FACTORY_CODE_TOOL_PAYLOADS === "1" &&
      !call.name.endsWith("cloudwatch_investigate") &&
      !call.name.endsWith("cloudwatch_read") &&
      !call.name.endsWith("cloudwatch_visualize") &&
      !call.name.endsWith("cloudwatch_report")
    )
      toolPackets.set(next, packet);
    report(call.name, { tool: next });
  }

  function codex(event: string, data: typeof item.Type) {
    const type = data.type;

    if (
      ![
        "command_execution",
        "file_change",
        "web_search",
        "mcp_tool_call",
      ].includes(type)
    )
      return;
    const id = data.id ?? "anonymous-" + missing++;
    const files = data.changes?.map((c) => c.path) ?? [];

    const input =
      data.command ??
      data.query ??
      data.changes?.map((c) => (c.kind ?? "edit") + " " + c.path).join("\n") ??
      (isInput(data.arguments) ? fields(data.arguments) : "");

    const name =
      labels.get(type) ||
      [data.server, data.tool].filter(Boolean).join(" · ") ||
      "Calling a tool";

    const call = begin(id, type, input, files, name);

    if (!call) return;

    let status: ToolActivity["status"] = "running";

    if (event === "item.completed" || data.status === "completed")
      status = "completed";

    if (data.status === "failed" || data.error || data.exit_code)
      status = "failed";

    if (data.status === "declined") status = "declined";

    record(
      id,
      call,
      status,
      data.aggregated_output ?? data.error?.message ?? "",
      data.exit_code ?? null,
      data,
    );
  }

  function claude(block: typeof part.Type) {
    if (block.type === "tool_use") {
      const name = block.name ?? "Tool";
      const file = isInput(block.input) ? block.input.file_path : "";
      const id = block.id ?? "anonymous-" + missing++;

      const call = begin(
        id,
        name,
        isInput(block.input) ? fields(block.input) : "",
        file && editing.has(name) ? [file] : [],
      );

      if (call) record(id, call, "running", "", null, block);
    } else if (block.type === "tool_result" && block.tool_use_id) {
      const id = block.tool_use_id;
      const call = calls.get(id);

      if (!call) return;

      const text =
        call.kind === "command" || call.kind === "search" || block.is_error
          ? output(block)
          : "";

      const code =
        call.kind === "command" && block.is_error
          ? /^Exit code (\d{1,6})\b/i.exec(text)?.[1]
          : undefined;

      record(
        id,
        call,
        block.is_error ? "failed" : "completed",
        text,
        code ? Number(code) : null,
        block,
      );
    }
  }

  return { codex, claude };
}
