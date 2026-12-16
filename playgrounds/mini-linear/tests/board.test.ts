import { expect, it } from "vitest";
import { byPriority, estimate, matches } from "../src/board";
import { seed } from "../src/seed";

it("orders by priority with newest IDs first on ties", () => {
  expect(
    seed()
      .sort(byPriority)
      .slice(0, 4)
      .map((i) => i.id),
  ).toEqual([106, 109, 105, 103]);
});
it("matches titles, details and issue identifiers", () => {
  const invite = seed().find((issue) => issue.id === 109)!;
  for (const query of [" invite ", "CONFIRMATION", "orb-109"])
    expect(matches(invite, query)).toBe(true);
  expect(matches(invite, "alerts")).toBe(false);
});
it("sums the visible estimates including zero-point issues", () => {
  expect(estimate(seed())).toBe(35);
  expect(estimate([])).toBe(0);
  expect(estimate([{ ...seed()[0], points: 0 }])).toBe(0);
});
