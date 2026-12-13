import { Predicate, Schema as S } from "effect";

// Only retain public messages and short tool labels. Raw tool payloads, reasoning
// and provider metadata never go into the thread history.
const eventSchema = S.Struct({
  type: S.String,
  item: S.optional(S.Struct({ type: S.String, text: S.optional(S.String) })),
  message: S.optional(
    S.Union([
      S.String,
      S.Struct({
        content: S.optional(
          S.Array(S.Struct({ type: S.String, name: S.optional(S.String) })),
        ),
      }),
    ]),
  ),
  result: S.optional(S.String),
  is_error: S.optional(S.Boolean),
  error: S.optional(S.Struct({ message: S.String })),
});

const decode = S.decodeUnknownSync(eventSchema);

export function providerOutput(report: (line: string) => void) {
  let pending = "",
    last = "",
    error = "",
    count = 0;

  function note(text: string) {
    if (count++ < 60) report(text);
  }

  function parse(line: string) {
    if (!line.trim()) return;
    let event;

    try {
      event = decode(JSON.parse(line));
    } catch {
      return;
    }

    switch (event.type) {
      case "item.started":
        if (event.item?.type === "command_execution") note("Running a command");

        if (event.item?.type === "mcp_tool_call") note("Calling a tool");
        break;
      case "item.completed":
        if (event.item?.type === "agent_message" && event.item.text) {
          if (last) note(last.slice(0, 320));
          last = event.item.text;
        }

        if (event.item?.type === "file_change") note("Edited files");
        break;
      case "assistant":
        if (event.message && !Predicate.isString(event.message))
          for (const part of event.message.content ?? [])
            if (part.type === "tool_use")
              note("Using " + (part.name ?? "a tool"));
        break;
      case "result":
        if (event.is_error) error = event.result || "Claude Code failed";
        else last = event.result ?? "";
        break;
      case "turn.failed":
        error = event.error?.message ?? "Codex turn failed";
        break;
      case "error":
        if (Predicate.isString(event.message)) error = event.message;
        break;
      case "turn.completed":
        error = "";
        break;
    }
  }

  return {
    write(chunk: string) {
      const lines = (pending + chunk).split("\n");
      pending = (lines.pop() ?? "").slice(-2000000);

      for (const line of lines) parse(line);
    },
    finish() {
      parse(pending);

      return { text: last.slice(-60000), error: error.slice(0, 1400) };
    },
  };
}
