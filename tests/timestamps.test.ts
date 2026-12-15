import { expect, it } from "vitest";
import { messageTime } from "../src/features/threads/timestamps.ts";

it("labels messages by local calendar day, including across New Year", () => {
  const now = new Date(2026, 0, 1, 0, 5).getTime();
  const prior = new Date(2025, 11, 31, 23, 55);
  const stamp = messageTime(prior.getTime(), now);
  expect(stamp.text).toBe("Yesterday · 23:55");
  expect(stamp.title).toContain("31 December 2025");
  expect(stamp.datetime).toBe(prior.toISOString());
  expect(messageTime(now, now).text).toBe("00:05");
});

it("adds the year only to older messages from a different year", () => {
  const now = new Date(2026, 4, 8, 14).getTime();

  const stamp = (year: number) =>
    messageTime(new Date(year, 2, 1, 9, 3).getTime(), now).text;

  expect(stamp(2026)).toBe("1 Mar · 09:03");
  expect(stamp(2025)).toBe("1 Mar 2025 · 09:03");
});
