import { expect, it } from "vitest";
import { Schema as S } from "effect";
import { providerOutput } from "../server/adapters/agents/provider-output.ts";
import { entry } from "../server/features/runs/events.ts";
import { Entry } from "../shared/contracts.ts";
import {
  announcement,
  timeline,
  windowTitle,
} from "../src/features/activity/state.ts";

function capture(details = true) {
  const entries: Entry[] = [entry("chat", "request", "Build")];

  const stream = providerOutput(
    (text, detail) =>
      entries.push(Entry.make({ ...entry("chat", "log", text), ...detail })),
    "/work",
    details,
  );

  function event(type: string, fields: S.JsonObject) {
    const line = JSON.stringify({ type, ...fields }) + "\n";
    stream.write(line.slice(0, 7));
    stream.write(line.slice(7));
  }

  function calls() {
    return entries.flatMap((e) => (e.tool ? [e.tool] : []));
  }

  return { entries, stream, event, calls };
}

it("joins snapshots by invocation and keeps exit codes and latest output after reload", () => {
  const { entries, stream, event, calls } = capture();
  const command = { type: "command_execution", id: "a" };
  event("item.started", { item: { ...command, command: "pnpm test" } });
  event("item.updated", {
    item: { ...command, aggregated_output: "In progress" },
  });
  event("item.completed", {
    item: { type: "web_search", id: "b", query: "guide" },
  });
  event("item.completed", {
    item: {
      ...command,
      exit_code: 4,
      aggregated_output: "x".repeat(15000) + "end",
    },
  });
  event("item.completed", {
    item: { ...command, exit_code: 0, aggregated_output: "duplicate" },
  });
  event("item.completed", { item: { type: "agent_message", text: "Report" } });
  expect(stream.finish()).toEqual({ text: "Report", error: "" });
  expect(calls()).toHaveLength(4);
  expect(calls()[1].output).toBe("In progress");

  const persisted = S.decodeSync(S.fromJsonString(S.Array(Entry)))(
    JSON.stringify(entries),
  );

  const run = { entries: persisted, status: "completed" } as const;
  const group = timeline(run, "Show all").groups.get(1);
  expect(group).toHaveLength(2);
  expect(group?.[0]).toMatchObject({
    input: "pnpm test",
    exit: 4,
    status: "failed",
    clipped: true,
    turn: 0,
  });
  expect(group?.[0].output.length).toBe(12000);
  expect(group?.[0].output.endsWith("end")).toBe(true);
  expect(group?.[1]).toMatchObject({
    input: "guide",
    kind: "search",
    status: "completed",
  });
  expect(timeline(run, "Hide successful").groups.get(1)).toHaveLength(1);
});

it("separates commentary from the report and drops malformed, oversized and reasoning events", () => {
  const { stream, event, entries } = capture();
  stream.write("not json\n");
  stream.write("x".repeat(2000001));
  stream.write(
    '{"type":"item.completed","item":{"type":"agent_message","text":"ignored"}}\n',
  );
  event("item.completed", { item: { type: "reasoning", text: "private" } });
  event("item.completed", {
    item: { type: "agent_message", text: "Preparing" },
  });
  event("item.completed", {
    item: { type: "agent_message", text: "Testing", phase: "commentary" },
  });
  stream.write(
    '{"type":"item.completed","item":{"type":"agent_message","text":"Ready"}}',
  );
  expect(stream.finish().text).toBe("Ready");
  expect(entries.filter((e) => e.intermediate).map((e) => e.text)).toEqual([
    "Preparing",
    "Testing",
  ]);
  expect(JSON.stringify(entries)).not.toMatch(/ignored|private/);
});

it("preserves Claude tool results by id while withholding file contents, arbitrary inputs and secrets", () => {
  const { event, stream, calls, entries } = capture();
  event("assistant", {
    message: {
      content: [
        { type: "thinking", thinking: "hidden reasoning" },
        { type: "text", text: "Looking now" },
        {
          type: "tool_use",
          id: "a",
          name: "Bash",
          input: {
            command: "npm test --token=hidden-password",
            other: "hidden input",
          },
        },
        {
          type: "tool_use",
          id: "b",
          name: "Read",
          input: { file_path: "config" },
        },
        {
          type: "tool_use",
          id: "c",
          name: "Write",
          input: { file_path: "/work/index.ts", content: "hidden file" },
        },
      ],
    },
  });
  event("user", {
    message: {
      content: [
        { type: "tool_result", tool_use_id: "b", content: "hidden file" },
        {
          type: "tool_result",
          tool_use_id: "a",
          is_error: true,
          content: [
            {
              type: "text",
              text: "Exit code 3\nAuthorization: Bearer hidden-key\nhttps://service.test/api?key=hidden-query",
            },
          ],
        },
        { type: "tool_result", tool_use_id: "c", content: "hidden edit" },
      ],
    },
  });
  event("assistant", {
    message: { content: [{ type: "text", text: "Finished" }] },
  });
  event("result", { result: "Finished" });
  expect(stream.finish().text).toBe("Finished");
  expect(entries.filter((e) => e.intermediate)).toHaveLength(1);
  expect(calls()[4]).toMatchObject({
    status: "failed",
    exit: 3,
    input: "npm test --token=[redacted]",
  });
  expect(calls()[5].files).toEqual(["index.ts"]);
  expect(JSON.stringify(entries)).not.toContain("hidden");
});

it("omits raw MCP payloads and suppresses details when disabled", () => {
  const { event, entries, calls } = capture(false);
  event("item.completed", {
    item: {
      type: "mcp_tool_call",
      id: "a",
      tool: "read_thread",
      server: "factory",
      arguments: { path: "private" },
      result: { content: [{ type: "text", text: "private" }] },
    },
  });
  event("item.completed", {
    item: {
      type: "command_execution",
      id: "b",
      command: "private",
      aggregated_output: "private",
      exit_code: 0,
    },
  });
  expect(calls()[0]).toMatchObject({
    name: "factory · read_thread",
    status: "completed",
  });
  expect(calls()[1]).toMatchObject({ input: "", output: "", exit: 0 });
  expect(JSON.stringify(entries)).not.toContain("private");
});

it("retains failures and approvals when quiet, reveals progress during Find, and stops stale spinners", () => {
  const { event, entries } = capture();
  event("item.completed", {
    item: {
      type: "agent_message",
      phase: "commentary",
      text: "Reviewing files",
    },
  });
  event("item.started", {
    item: { type: "command_execution", command: "inspect files", id: "a" },
  });
  entries.push(
    entry("chat", "error", "Process stopped"),
    entry("chat", "request", "Retry"),
    entry("chat", "running", "Agent"),
  );
  const run = { entries, status: "running" } as const;
  const hidden = timeline(run, "Zen");
  expect(hidden.hidden.has(1)).toBe(true);
  expect(hidden.hidden.has(3)).toBe(false);
  expect(hidden.groups.size).toBe(0);
  const find = timeline(run, "Zen", { open: true, query: "files", index: 1 });
  expect(find.matches).toEqual([1, 2]);
  expect(find.groups.get(2)?.[0].status).toBe("interrupted");
  expect(find.index).toBe(2);
  entries.push(entry("chat", "gate", "Proceed?"));
  expect(timeline({ ...run, status: "waiting" }, "Zen").hidden.has(6)).toBe(
    false,
  );
});

it("announces tool starts once, always prioritizes status changes and never reads the final report", () => {
  const { entries, event } = capture();

  const start = {
    id: "one",
    status: "running",
    entries: [...entries],
  } as const;

  event("item.started", {
    item: { type: "command_execution", command: "npm run check", id: "a" },
  });
  const active = { ...start, entries: [...entries] };
  expect(announcement(start, active, "Status only")).toBe("");
  expect(announcement(start, active, "Everything")).toContain("npm run check");
  event("item.updated", {
    item: { type: "command_execution", aggregated_output: "busy", id: "a" },
  });
  expect(announcement(active, { ...start, entries }, "Everything")).toBe("");

  const end = {
    ...start,
    entries: [...entries, entry("chat", "result", "Full report")],
    status: "completed",
  } as const;

  expect(announcement(active, end, "Everything")).toBe("Done");
  expect(
    announcement(active, { ...end, status: "waiting" }, "Status only"),
  ).toBe("Needs approval");
  expect(
    windowTitle({ title: "Task", status: "waiting" }, "App", "Factory"),
  ).toBe("Needs approval · Task · App · Factory");
  expect(
    windowTitle({ title: "Task", status: "completed" }, "App", "Factory"),
  ).toBe("Task · App · Factory");
});
