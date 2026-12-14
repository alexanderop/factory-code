import { expect, it } from "vitest";
import { Incident } from "../shared/aws.ts";
import { analyze, classify, percentile } from "../src/features/aws/analysis.ts";
import { clean } from "../server/adapters/agents/activity.ts";

const end = Date.parse("2026-03-08T00:05:00Z") / 1000;

const empty = Incident.make({
  minutes: 5,
  end,
  scanned: 0,
  group: "/checkout",
  region: "us-east-1",
  events: [],
  truncated: false,
});

function event(minute: number, message: string) {
  return { time: (end - 300 + minute * 60) * 1000, stream: "test", message };
}

it("separates the comparison window and groups changing IDs, keeping severity and p95 aligned to UTC minutes", () => {
  const r = analyze({
    ...empty,
    events: [
      event(
        4,
        '{"level":"ERROR","message":"Timeout on request 72","durationMs":940}',
      ),
      event(
        4,
        '{"statusCode":503,"message":"Timeout on request 17","durationMs":450}',
      ),
      event(4, '{"level":"info","message":"No error","durationMs":40}'),
      event(0, "WARN retry"),
      event(-1, "Timeout on request 1234"),
      event(-5, "Exception"),
    ],
  });

  expect(r.rows).toHaveLength(4);
  expect(r.totals).toEqual({ Error: 2, Warning: 1, Other: 1 });
  expect(r.peak.time).toBe(event(4, "").time);
  expect(r.bins[4]).toMatchObject({
    Error: 2,
    Other: 1,
    previous: 1,
    p95: 940,
  });
  expect(r.bins[0]).toMatchObject({ Warning: 1, previous: 1, p95: null });
  expect(r.previous).toBe(2);
  expect(r.groups).toEqual([
    { name: "Timeout on request …", count: 2, previous: 1 },
  ]);
  expect(percentile(Array.from({ length: 20 }, (_, i) => i + 1))).toBe(19);
});

it("recognizes redacted structured logs and handles missing, invalid and zero durations", () => {
  const message = clean(
    '{"level":"ERROR","trace_id":"abc","token":"hidden","errorType":"Limit","duration_ms":0}',
  );

  expect(message).not.toContain("hidden");
  expect(classify(event(0, message))).toMatchObject({
    level: "Error",
    pattern: "Limit",
    requestId: "abc",
    latency: 0,
  });

  for (const text of [
    '{"durationMs":-2}',
    '{"latencyMs":null}',
    '{"durationMs":" "}',
    "unstructured",
    "{bad json",
  ]) {
    expect(classify(event(0, text)).latency).toBeNull();
  }
});

it("marks missing and partial minutes, without treating absent latency as zero", () => {
  expect(
    analyze(empty).bins.every((b) => !b.incomplete && b.p95 === null),
  ).toBe(true);

  const sampled = analyze({
    ...empty,
    truncated: true,
    events: [event(4, "done"), event(2, "Error")],
  });

  expect(sampled.bins.map((b) => b.incomplete)).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
  expect(percentile(sampled.latencies)).toBeNull();
});
