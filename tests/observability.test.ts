import { expect, it } from "vitest";
import { Schema } from "effect";
import { VisualRequest } from "../shared/aws.ts";
import { Resource, services } from "../shared/observability.ts";
import {
  aggregate,
  aggregateQueries,
} from "../server/adapters/aws/aggregates.ts";
import { metricRequest, metricPlot } from "../server/adapters/aws/metrics.ts";
import {
  costPlot,
  costRequest,
  tracePlots,
} from "../server/adapters/aws/sources.ts";

const end = Date.UTC(2026, 1, 15) / 1000;
const window = { end, minutes: 5 };
const minute = end / 60 - 1;
const metadata = { $metadata: {} };

function data(...rows: Record<string, string | number>[]) {
  return {
    ...metadata,
    results: rows.map((r) =>
      Object.entries(r).map(([field, value]) => ({
        field,
        value: String(value),
      })),
    ),
  };
}

it("limits views, times and metric dimensions at the API boundary", () => {
  const valid = {
    mode: "Visualize",
    views: ["Trace", "Costs"],
    minutes: 30,
    end: null,
  };

  const is = Schema.is(VisualRequest);
  expect(is(valid)).toBe(true);

  for (const views of [[], ["raw"], ["Trace", "Costs", "NewErrors", "Latency"]])
    expect(is({ ...valid, views })).toBe(false);
  expect(is({ ...valid, minutes: 90 })).toBe(false);
  expect(Schema.is(Resource)({ service: "ECS", name: "cluster" })).toBe(false);
  expect(Schema.is(Resource)({ service: "ECS", name: "cluster/service" })).toBe(
    true,
  );
});

it("uses full-window HTTP aggregates, checks denominators and preserves missing samples", () => {
  const report = aggregate(
    "Traffic",
    window,
    data({ minute, hits: 5300, failed: 53, clientErrors: 600 }),
  );

  expect(report.rows[1].values).toEqual([null, null, null, null, 1]);
  expect(() =>
    aggregate(
      "Traffic",
      window,
      data({ minute, hits: 1, failed: 2, clientErrors: 0 }),
    ),
  ).toThrow();
  expect(
    aggregate("Latency", window, data({ minute, band: 5, hits: 9 })).rows[0]
      .values,
  ).toEqual([null, null, null, null, 0]);
  expect(aggregate("Latency", window, data()).kind).toBe("Notice");

  for (const expression of Object.values(aggregateQueries(window))) {
    expect(expression).toContain("stats ");
    expect(expression).not.toContain("limit 1001");
  }
});

it("compares releases, error patterns and explicit business events", () => {
  const release = aggregate(
    "Releases",
    window,
    data({
      category: "v2",
      hits: 50,
      failed: 5,
      clientErrors: 2,
      latency: 246,
    }),
  );

  expect(release.rows[0].values).toEqual([10, 50, 5, 2, 246]);

  const counts = data(
    { category: "payment_failed", hits: 5, prior: 0 },
    { category: "timeout", hits: 0, prior: 9 },
    { category: "token=private", hits: 8, prior: 5 },
  );

  const errors = aggregate("NewErrors", window, counts);
  expect(errors.rows.map((r) => r.detail)).toEqual([
    "New",
    "Resolved",
    "Increasing",
  ]);
  expect(JSON.stringify(errors)).not.toContain("private");
  expect(aggregate("Business", window, counts).rows[0].values).toEqual([
    5, 0, 5,
  ]);
});

it("aligns deployments, robust prior baselines, Lambda reports and slow query durations", () => {
  const rows = data(
    { minute, failed: 8, deployed: 1 },
    ...Array.from({ length: 5 }, (_, i) => ({
      minute: minute - 5 - i,
      failed: 1,
    })),
  );

  expect(aggregate("Anomalies", window, rows).expected).toEqual({
    low: 0,
    high: 2,
  });
  expect(aggregate("Anomalies", window, data({ minute, failed: 8 })).kind).toBe(
    "Notice",
  );
  expect(
    aggregate("Deployments", window, data({ minute, failed: 8, deployed: 1 }))
      .markers?.[0].index,
  ).toBe(4);
  expect(
    aggregate(
      "ColdStarts",
      window,
      data({
        minute,
        hits: 20,
        cold: 2,
        init: 100,
        duration: 230,
        memory: 400,
        configured: 512,
      }),
    ).rows.map((r) => r.values[4]),
  ).toEqual([2, 10, 100, 230, 400, 512]);
  expect(
    aggregate(
      "SlowQueries",
      window,
      data({ minute, hits: 4, latency: 300, longest: 670 }),
    ).rows[2].values[4],
  ).toBe(670);
});

it.each(services)(
  "binds %s metrics to the selected dimension and skips incomplete series",
  (service) => {
    const resource = {
      service,
      name: service === "ECS" ? "cluster/service" : "target",
    };

    const input = metricRequest(resource, window);
    const queries = input.MetricDataQueries ?? [];
    expect(queries.length).toBeGreaterThanOrEqual(3);

    for (const q of queries)
      expect(q.MetricStat?.Metric?.Dimensions?.[0].Value).toBe(
        service === "ECS" ? "cluster" : "target",
      );

    const series = {
      Id: "m0",
      Timestamps: [new Date(minute * 60000), new Date((minute - 2) * 60000)],
      Values: [2, 0],
    };

    const plot = metricPlot(resource, window, {
      ...metadata,
      MetricDataResults: [
        { ...series, StatusCode: "Complete" },
        { ...series, Id: "m1", StatusCode: "PartialData" },
      ],
    });

    expect(plot.rows[0].values).toEqual([null, null, 0, null, 2]);
    expect(plot.rows[1].values.every((n) => n === null)).toBe(true);
  },
);

it("scopes X-Ray to the selected trace and omits raw documents", () => {
  const document = {
    id: "api",
    start_time: 1,
    end_time: 4,
    name: "Checkout",
    subsegments: [
      {
        name: "Database",
        id: "db",
        start_time: 2,
        end_time: 3,
        sql: "private",
        error: true,
      },
    ],
  };

  const result = tracePlots("trace", {
    ...metadata,
    Traces: [
      { Id: "trace", Segments: [{ Document: JSON.stringify(document) }] },
    ],
  });

  expect(result.Trace.rows[1]).toMatchObject({
    offset: 1000,
    values: [1000],
    fault: true,
    parent: 0,
  });
  expect(result.Dependencies.rows[0].label).toBe("Checkout");
  expect(JSON.stringify(result)).not.toContain("private");
});

it("compares two complete weeks of service costs and marks estimates", () => {
  const days = Array.from({ length: 14 }, (_, i) => ({
    TimePeriod: {
      End: new Date((end - (13 - i) * 86400) * 1000).toISOString().slice(0, 10),
      Start: new Date((end - (14 - i) * 86400) * 1000)
        .toISOString()
        .slice(0, 10),
    },
    Estimated: i === 13,
    Groups: [
      {
        Keys: ["Lambda"],
        Metrics: { UnblendedCost: { Amount: i < 7 ? "1" : "3", Unit: "USD" } },
      },
    ],
  }));

  const report = costPlot("account", end, { ...metadata, ResultsByTime: days });
  expect(report.rows[0].values).toEqual([21, 7, 14]);
  expect(report.note).toContain("estimates");
  expect(costRequest("account", end, "Workload").GroupBy).toEqual([
    { Type: "TAG", Key: "Workload" },
  ]);

  for (const entry of days) entry.Groups[0].Keys = ["Workload$checkout"];
  expect(
    costPlot("account", end, { ...metadata, ResultsByTime: days }, "Workload")
      .rows[0].label,
  ).toBe("checkout");
  expect(
    costPlot("account", end, {
      ...metadata,
      ResultsByTime: days,
      NextPageToken: "more",
    }).kind,
  ).toBe("Notice");
});
