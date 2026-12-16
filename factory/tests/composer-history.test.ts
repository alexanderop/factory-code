import { expect, it } from "vitest";
import { entry } from "../server/features/runs/events.ts";
import { stepPrompt } from "../src/features/composer/history.ts";

it("keeps history inside a side chat and stable as new turns arrive", () => {
  const entries = [
    entry("", "request", "From the parent"),
    entry("", "request", "First"),
    entry("", "result", "Done"),
    entry("", "steer", "Second"),
  ];

  const run = {
    entries,
    sideChat: { parent: "main", start: 1, withParent: true },
  };

  const last = stepPrompt(run, -1, true);
  expect(last).toBe(3);
  entries.push(entry("", "request", "Just added"));
  expect(stepPrompt(run, last, true)).toBe(1);
  expect(stepPrompt(run, last, false)).toBe(4);
  expect(stepPrompt(run, 1, true)).toBe(1);
  expect(stepPrompt(run, 4, false)).toBe(-1);
});

it("skips consecutive repeats while preserving prompts with distinct attachments", () => {
  const file = { id: "one", name: "notes.txt", type: "text/plain", size: 5 };
  const prompt = entry("", "request", "Review");

  const run = {
    entries: [
      prompt,
      { ...prompt, attachments: [file] },
      entry("", "result", "reply"),
      { ...prompt, attachments: [file] },
      { ...prompt, attachments: [{ ...file, id: "two" }] },
      entry("", "request", ""),
    ],
  };

  expect(stepPrompt(run, -1, true)).toBe(4);
  expect(stepPrompt(run, 4, true)).toBe(3);
  expect(stepPrompt(run, 3, true)).toBe(0);
  expect(stepPrompt(run, 1, false)).toBe(4);
});
