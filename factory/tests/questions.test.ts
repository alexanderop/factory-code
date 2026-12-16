import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Schema as S } from "effect";
import { attachments } from "../server/adapters/agents/attachments.ts";
import { it, expect, vi } from "vitest";
import {
  codexQuestions,
  claudeQuestions,
} from "../server/adapters/agents/questions.ts";
import { claudeFiles } from "../server/adapters/agents/steerFiles.ts";
import { formatAnswers, validQuestions } from "../shared/questions.ts";
import type { Ask } from "../server/ports.ts";

const item = {
  header: "",
  question: "Choose",
  options: [{ label: "Dev", description: "" }],
  multiple: true,
  custom: true,
};

const params = {
  threadId: "t",
  turnId: "a",
  questions: [{ ...item, id: " one " }],
};

it("rejects foreign, duplicate, malformed and secret Codex questions and expires the correct request", async () => {
  const send = vi.fn(),
    close = vi.fn();

  const ask = vi.fn<Ask>(() => ({ close, receipt: "Opened" }));
  const api = codexQuestions(ask, send);
  expect(api.request("k", params, "t", "b")).toBe(false);
  expect(api.request("k", params, "other", "a")).toBe(false);
  expect(
    api.request(
      "k",
      { ...params, questions: [{ ...params.questions[0], isSecret: true }] },
      "t",
      "a",
    ),
  ).toBe(false);
  expect(
    api.request(
      "k",
      { ...params, questions: [...params.questions, ...params.questions] },
      "t",
      "a",
    ),
  ).toBe(false);
  expect(api.request("k", { threadId: "t" }, "t", "a")).toBe(false);
  expect(ask).not.toHaveBeenCalled();
  expect(api.request("k", params, "t", "a")).toBe(true);
  expect(api.request("k", params, "t", "a")).toBe(false);
  api.resolve({ requestId: "stale" });
  expect(close).not.toHaveBeenCalled();
  api.resolve({ requestId: "k" });
  expect(close).toHaveBeenCalledOnce();
  await expect(ask.mock.calls[0][1]!(null)).rejects.toThrow(/cancelled/);
  expect(send).not.toHaveBeenCalled();
  expect(api.request(2, params, "t", "a")).toBe(true);
  await ask.mock.calls[1][1]!(null);
  expect(send).toHaveBeenCalledWith({ id: 2, result: { answers: {} } });
  const asyncItem = { delivery: "async", questions: [{ title: "Why?" }] };
  api.message("a", asyncItem);
  api.message("a", asyncItem);
  expect(ask).toHaveBeenCalledTimes(3);
  expect(ask.mock.calls[2][1]).toBeUndefined();
});

it("denies unrelated Claude permission requests and removes cancelled questions", async () => {
  const write = vi.fn(),
    close = vi.fn();

  const ask = vi.fn<Ask>(() => ({ close, receipt: "Opened" }));
  const folder = claudeFiles();

  try {
    const receive = claudeQuestions(ask, folder, write);

    const request = {
      subtype: "can_use_tool",
      tool_name: "Bash",
      input: { questions: [{ ...item, multiSelect: true }] },
    };

    const event = { type: "control_request", request_id: "1", request };
    receive(event);
    expect(write.mock.calls[0][0]).toContain('"behavior":"deny"');
    expect(ask).not.toHaveBeenCalled();
    receive({
      ...event,
      request: { ...request, tool_name: "AskUserQuestion" },
    });
    receive({ type: "control_cancel_request", request_id: "1" });
    expect(close).toHaveBeenCalledOnce();
    await expect(ask.mock.calls[0][1]!(null)).rejects.toThrow(/cancelled/);
    expect(write).toHaveBeenCalledOnce();
  } finally {
    folder.close();
  }
});

it("validates the combined answer and attachment limits across the whole set", () => {
  expect(validQuestions([])).toBe(false);
  expect(
    validQuestions([{ ...item, options: [...item.options, ...item.options] }]),
  ).toBe(false);

  const set = {
    key: "a",
    index: 0,
    position: 1,
    items: [item, item],
    blocking: false,
  };

  const answer = { text: "", choices: [0], attachments: [] };
  expect(() => formatAnswers(set, [answer])).toThrow(/each/);

  const files = Array.from({ length: 101 }, (_, i) => ({
    id: String(i),
    type: "text/plain",
    size: 5,
    name: "question.txt",
  }));

  const local = {
    ...set,
    localNotes: true,
    items: [{ ...item, multiple: false }],
  };

  const attached = {
    ...answer,
    text: "Use the branch fixture",
    attachments: files.slice(0, 1),
  };

  const result = formatAnswers(local, [attached]);
  expect(result.values).toEqual([["Dev", "Use the branch fixture"]]);
  expect(result.attachments).toEqual(attached.attachments);
  expect(result.prompt).toContain("File · question.txt");
  expect(() =>
    formatAnswers(set, [
      { ...answer, attachments: files.slice(0, 51) },
      { ...answer, attachments: files.slice(51) },
    ]),
  ).toThrow(/100/);
});

it("delivers an optional question from the scoped MCP server without waiting for a turn", async () => {
  const receive = vi.fn<Ask>(() => ({
    close: () => {},
    receipt: "Two optional questions opened",
  }));

  const tools = attachments(
    process.cwd(),
    () => {},
    process.cwd(),
    "project",
    undefined,
    [],
    receive,
  );

  const client = new Client({ name: "questions-test", version: "1" });

  try {
    const config = S.decodeSync(
      S.fromJsonString(
        S.Struct({
          mcpServers: S.Struct({
            factory_code: S.Struct({
              command: S.String,
              args: S.Array(S.String),
            }),
          }),
        }),
      ),
    )(tools.claude[1]).mcpServers.factory_code;

    await client.connect(
      new StdioClientTransport({
        command: config.command,
        args: [...config.args],
      }),
    );

    const invalid = await client.callTool({
      name: "ask_user",
      arguments: { questions: [{ question: "Pick", custom: false }] },
    });

    expect(invalid.isError).toBe(true);

    const valid = await client.callTool({
      name: "ask_user",
      arguments: {
        optional: true,
        questions: [
          { question: "Why?", decisionKey: "reason" },
          {
            question: "Which scope?",
            options: [{ label: "Per video", recommended: true }],
          },
        ],
      },
    });

    expect(valid.isError).toBeFalsy();
    expect(valid.content).toEqual([
      { type: "text", text: "Two optional questions opened" },
    ]);
    receive.mockImplementationOnce(() => {
      throw Error("Duplicate question identity.");
    });

    const rejected = await client.callTool({
      name: "ask_user",
      arguments: { questions: [{ question: "Duplicate?" }] },
    });

    expect(rejected.isError).toBe(true);
    expect(rejected.content).toEqual([
      { type: "text", text: "Duplicate question identity." },
    ]);
  } finally {
    await client.close();
    tools.close();
  }

  expect(receive.mock.calls.slice(0, 1)).toEqual([
    [
      [
        {
          header: "",
          question: "Why?",
          decisionKey: "reason",
          options: [],
          multiple: false,
          custom: true,
        },
        {
          header: "",
          question: "Which scope?",
          options: [{ label: "Per video", description: "", recommended: true }],
          multiple: false,
          custom: true,
        },
      ],
      undefined,
      true,
    ],
  ]);
}, 12000);
