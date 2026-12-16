import { claudeStream } from "./claudeStream.ts";
import { meter } from "./usage.ts";
import { Predicate, Schema as S } from "effect";
import type { Detail } from "../../../shared/activity.ts";
import { item, part, toolStream } from "./activity.ts";

const eventSchema = S.Struct({
  type: S.String,
  subtype: S.optionalKey(S.String),
  task_id: S.optionalKey(S.String),
  status: S.optionalKey(S.String),
  summary: S.optionalKey(S.String),
  description: S.optionalKey(S.String),
  event: S.optionalKey(S.Json),
  parent_tool_use_id: S.optionalKey(S.NullOr(S.String)),
  item: S.optional(item),
  message: S.optional(
    S.Union([S.String, S.Struct({ content: S.optional(S.Array(part)) })]),
  ),
  result: S.optional(S.String),
  is_error: S.optional(S.Boolean),
  error: S.optional(S.Struct({ message: S.String })),
});

const valid = S.is(eventSchema);
const messageStart = S.is(S.Struct({ type: S.Literal("message_start") }));

export function providerOutput(
  report: (line: string, detail?: Detail) => void,
  cwd = "",
  details = process.env.FACTORY_CODE_TOOL_DETAILS !== "0",
  replay?: (event: S.Json) => boolean,
) {
  let pending = "",
    last = "",
    error = "",
    count = 0;

  const partial = claudeStream((preview) => report("", { preview }));
  const usage = meter();
  let flushed = false;
  const tools = toolStream(report, cwd, details);

  function intermediate() {
    partial.clear();

    if (last && count++ < 60)
      report(last.slice(0, 2000), { intermediate: true });
    last = "";
  }

  // Delay unclassified assistant text until a later message or tool proves it
  // was progress. The CLI's final report belongs in the result entry once.
  function message(text: string) {
    if (!text.trim()) return;

    if (last && last !== text) intermediate();
    last = text;
  }

  function parse(line: string) {
    if (!line.trim() || line.length > 2000000) return;
    let event;

    try {
      const raw: S.Json = JSON.parse(line);

      if (replay?.(raw)) {
        intermediate();

        return;
      }

      if (!valid(raw)) return;
      event = raw;

      if (
        event.type === "system" &&
        event.task_id &&
        ["task_started", "task_progress", "task_notification"].includes(
          event.subtype ?? "",
        )
      ) {
        report(
          [
            "Background task",
            event.task_id,
            event.status ?? event.subtype,
            event.summary ?? event.description,
          ]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 2000),
        );

        return;
      }

      if (event.parent_tool_use_id) return;

      const measurement =
        event.type === "stream_event"
          ? messageStart(event.event)
            ? event.event
            : undefined
          : raw;

      if (
        measurement &&
        [
          "stream_event",
          "assistant",
          "result",
          "rate_limit_event",
          "turn.completed",
        ].includes(event.type)
      ) {
        const context = usage.observe(measurement);

        if (context) report("", { context });
      }
    } catch {
      return;
    }

    switch (event.type) {
      case "stream_event":
        partial.observe(event.event);
        break;
      case "item.started":
      case "item.updated":
      case "item.completed": {
        const data = event.item;

        if (!data) break;

        if (
          data.type === "agent_message" &&
          data.text &&
          event.type === "item.completed"
        ) {
          message(data.text);

          if (data.phase === "commentary") intermediate();
        } else if (
          [
            "command_execution",
            "mcp_tool_call",
            "file_change",
            "web_search",
          ].includes(data.type)
        ) {
          intermediate();
          tools.codex(event.type, data);
        }

        break;
      }

      case "assistant":
      case "user":
        if (event.message && !Predicate.isString(event.message))
          for (const block of event.message.content ?? []) {
            if (
              event.type === "assistant" &&
              block.type === "text" &&
              block.text
            )
              message(block.text);

            if (event.type === "assistant" && block.type === "tool_use") {
              intermediate();
              tools.claude(block);
            }

            if (event.type === "user" && block.type === "tool_result")
              tools.claude(block);
          }

        break;
      case "result":
        if (event.is_error) error = event.result || "Claude Code failed";
        else if (event.result?.trim()) last = event.result;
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

  let oversized = false;

  return {
    write(chunk: string) {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop() ?? "";

      for (const line of lines) {
        if (!oversized) parse(line);
        oversized = false;
      }

      if (pending.length > 2000000 || oversized) {
        oversized = true;
        pending = "";
      }
    },
    finish() {
      if (!flushed) {
        flushed = true;

        if (!oversized) parse(pending);
        const reading = usage.reading();

        if (reading) report("Usage", { usage: reading });
      }

      return { text: last.slice(-60000), error: error.slice(0, 1400) };
    },
  };
}
