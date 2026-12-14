import { expect, it, vi } from "vitest";
import type { Schema as S } from "effect";
import { providerOutput } from "../server/adapters/agents/provider-output.ts";
import { replyStreams } from "../server/features/runs/streaming.ts";
import { entry } from "../server/features/runs/events.ts";
import {
  currentPreview,
  type ReplyPreview,
  replyLimit,
} from "../shared/streaming.ts";

it("replays a context reading without rendering a partial reply and clears it on a new stage", () => {
  const streams = replyStreams();
  const first = streams.open("a", 1);
  first.measure({ model: "tiny", input: 10, contextWindow: 20 });
  const seen: ReplyPreview[] = [];
  const unsubscribe = streams.subscribe((frame) => seen.push(frame));
  expect(seen[0]).toMatchObject({ text: "", context: { input: 10 } });
  first.publish({ text: "partial", commentary: false });
  expect(streams.current("a")?.context?.input).toBe(10);
  const next = streams.open("a", 3);
  first.measure({ model: "tiny", input: 40 });
  expect(streams.current("a")?.context).toBeUndefined();
  unsubscribe();
  first.close();
  next.close();
});

it("replays the latest text while coalescing frames and invalidates old senders", () => {
  vi.useFakeTimers();

  try {
    const streams = replyStreams();
    const seen: ReplyPreview[] = [];
    const off = streams.subscribe((frame) => seen.push(frame));
    const a = streams.open("a", 1);
    const b = streams.open("b", 1);
    const send = (text: string) => a.publish({ text, commentary: false });
    send("one");
    send("one two");
    b.publish({ text: "second", commentary: true });
    expect(seen).toEqual([]);
    const replay: ReplyPreview[] = [];
    const unsubscribe = streams.subscribe((frame) => replay.push(frame));
    expect(replay.map((f) => f.text)).toEqual(["one two", "second"]);
    unsubscribe();
    vi.advanceTimersByTime(100);
    expect(seen).toEqual(replay);
    send("new");
    send("");
    expect(seen.at(-1)?.text).toBe("");
    send("old");
    const next = streams.open("a", 5);
    next.publish({ text: "next", commentary: false });
    send("late callback");
    a.close();
    b.close();
    vi.advanceTimersByTime(100);
    expect(seen.slice(3).map((f) => f.text)).toEqual(["next"]);
    expect(seen.at(-1)?.index).toBe(5);
    off();
    next.close();
    streams.subscribe((frame) => seen.push(frame));
    expect(seen).toHaveLength(4);
  } finally {
    vi.useRealTimers();
  }
});

it("limits previews to the exact running stage across queued turns", () => {
  const frame = { id: "a", index: 0, text: "hello", commentary: false };
  const start = entry("build", "running", "builder");

  const run = {
    id: "a",
    status: "running",
    entries: [start, entry("build", "log", "log")],
  } as const;

  expect(currentPreview(run, frame)).toBe(true);
  expect(currentPreview({ ...run, status: "cancelled" }, frame)).toBe(false);
  expect(currentPreview({ ...run, id: "b" }, frame)).toBe(false);

  for (const kind of [
    "result",
    "request",
    "running",
    "gate",
    "error",
  ] as const) {
    expect(
      currentPreview(
        { ...run, entries: [...run.entries, entry("build", kind, "next")] },
        frame,
      ),
    ).toBe(false);
  }
});

it("streams only top-level Claude text and keeps completed output authoritative", () => {
  const previews: string[] = [],
    logs: string[] = [];

  const output = providerOutput((text, detail) => {
    if (detail?.preview) previews.push(detail.preview.text);
    else logs.push(text);
  });

  const packet = (event: S.JsonObject, parent: string | null = null) => {
    const line =
      JSON.stringify({
        type: "stream_event",
        event,
        parent_tool_use_id: parent,
      }) + "\n";

    output.write(line.slice(0, 13));
    output.write(line.slice(13));
  };

  const block = (type: string, index = 0) =>
    packet({
      type: "content_block_start",
      index,
      content_block: { type, text: "" },
    });

  const delta = (
    text: string,
    index = 0,
    parent: string | null = null,
    type = "text_delta",
  ) =>
    packet(
      { type: "content_block_delta", index, delta: { type, text } },
      parent,
    );

  block("thinking");
  delta("thinking");
  block("text", 1);
  delta("wrong");
  delta("private", 1, "nested");
  delta("arguments", 1, null, "input_json_delta");
  delta("hello", 1);
  delta(" world", 1);
  packet({ type: "content_block_stop", index: 1 });
  delta("extra", 1);
  output.write(
    JSON.stringify({
      type: "assistant",
      message: {
        content: [
          { type: "text", text: "hello world" },
          { type: "tool_use", name: "Read", id: "a", input: {} },
        ],
      },
    }) + "\n",
  );
  packet({ type: "message_start" });
  block("text");
  delta("new");
  output.write(JSON.stringify({ type: "result", result: "canonical text" }));
  expect(output.finish().text).toEqual("canonical text");
  expect(previews).toEqual(["hello", "hello world", "", "new"]);
  expect(logs.filter((l) => l === "hello world")).toHaveLength(1);
});

it("caps partial replies and never upgrades a delta to a successful final result", () => {
  let preview = "";

  const output = providerOutput((_, d) => {
    if (d?.preview) preview = d.preview.text;
  });

  for (const event of [
    { type: "content_block_start", content_block: { type: "text" } },
    {
      type: "content_block_delta",
      delta: { type: "text_delta", text: "x".repeat(replyLimit) + "end" },
    },
  ]) {
    output.write(
      JSON.stringify({ type: "stream_event", event: { ...event, index: 0 } }) +
        "\n",
    );
  }

  expect(preview).toHaveLength(replyLimit);
  expect(preview.endsWith("end")).toBe(true);
  expect(output.finish().text).toBe("");
});
