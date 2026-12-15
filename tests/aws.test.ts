import { expect, it, vi } from "vitest";
import { Schema } from "effect";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { profiles } from "../server/adapters/aws/sdk.ts";
import { awsHost } from "../server/adapters/aws/host.ts";
import type { Connection } from "../server/adapters/aws/query.ts";
import {
  AwsAction,
  AwsReply,
  AwsQuery,
  AwsSource,
  sameIdentity,
  type AwsSummary,
} from "../shared/aws.ts";

const identity = {
  account: "123456789012",
  arn: "arn:aws:sts::123456789012:assumed-role/Observer/session",
  principal: "role-id",
  profile: "team",
  region: "eu-central-1",
};

const source = AwsSource.make({ ...identity, group: "/checkout" });
const query = AwsQuery.make({ minutes: 30, mode: "Errors" });
const signal = new AbortController().signal;
const metadata = { $metadata: {} };
const actions = AwsAction.cases;

function fixture(overrides: Partial<Connection> = {}) {
  const client: Connection = {
    identity,
    cloud: {
      metrics: vi.fn(async () => metadata),
      costs: vi.fn(async () => metadata),
      trace: vi.fn(async () => metadata),
    },
    close: vi.fn(),
    groups: async () => ({ ...metadata, logGroups: [] }),
    start: vi.fn(async () => ({ ...metadata, queryId: "q" })),
    poll: async () => ({
      ...metadata,
      status: "Complete",
      results: [
        [
          { field: "@timestamp", value: "2026-03-08 02:05:00.000" },
          { field: "@message", value: "Error password=secret" },
        ],
      ],
    }),
    stop: vi.fn(async () => metadata),
    ...overrides,
  };

  const login = vi.fn(async () => {});

  const host = awsHost({
    profiles: async () => [
      { name: "team", region: identity.region, sso: true },
    ],
    connect: async () => client,
    login,
  });

  host.start("http://127.0.0.1:8080");

  return {
    host,
    client,
    login,
    enable: () => host.handle("a", actions.Enable.make({ source }), signal),
  };
}

it("discovers credentials and SSO profiles without exporting configuration or executing providers", async () => {
  const root = mkdtempSync(join(tmpdir(), "factory-aws-profiles-"));

  const paths = {
    configFilepath: join(root, "config"),
    filepath: join(root, "credentials"),
  };

  try {
    writeFileSync(
      paths.configFilepath,
      "[profile team]\nsso_session = staff\nregion = eu-west-2\n[sso-session staff]\nsso_region = eu-west-1\n[services local]\nkey = value\n",
    );
    writeFileSync(
      paths.filepath,
      "[dev]\naws_secret_access_key=hidden\nregion=eu-central-1\n",
    );
    expect(await profiles(paths)).toEqual([
      { name: "dev", region: "eu-central-1", sso: false },
      { name: "team", region: "eu-west-2", sso: true },
    ]);
    writeFileSync(paths.configFilepath, "");
    expect(await profiles(paths)).toHaveLength(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("allows only bounded query windows and literal log group names", () => {
  expect(Schema.is(AwsQuery)({ mode: "Trend", minutes: 720 })).toBe(false);
  expect(Schema.is(AwsQuery)({ mode: "custom", minutes: 30 })).toBe(false);
  expect(Schema.is(AwsSource)({ ...source, group: "*" })).toBe(false);
  expect(
    sameIdentity(identity, { ...identity, arn: identity.arn + "-2" }),
  ).toBe(true);
  expect(sameIdentity(identity, { ...identity, principal: "other-role" })).toBe(
    false,
  );
});

it("uses the CLI sign-in flow only on explicit request for a known SSO profile", async () => {
  const { host, login } = fixture();
  const target = { profile: "team", region: identity.region };
  await host.handle("a", actions.Connect.make({ target }), signal);
  await host.handle(
    "a",
    actions.Login.make({ target: { ...target, profile: "unknown" } }),
    signal,
  );
  expect(login).not.toHaveBeenCalled();
  await host.handle("a", actions.Login.make({ target }), signal);
  expect(login).toHaveBeenCalledOnce();
  expect(login).toHaveBeenCalledWith("team", expect.any(AbortSignal));
});

it("scopes access to one invocation, group and thread and records only a summary", async () => {
  const { host, client, enable } = fixture();
  const reports: AwsSummary[] = [];
  const report = (summary: AwsSummary) => reports.push(summary);
  expect(host.grant("a", report)).toBeUndefined();
  await enable();
  expect(host.grant("b", report)).toBeUndefined();
  const grant = host.grant("a", report);

  if (!grant) throw Error("Expected access");
  const result = await host.agent(grant.token, query, signal);
  expect(result).toMatchObject({
    result: { logs: [{ message: "Error password=[redacted]" }] },
  });
  expect(client.start).toHaveBeenCalledWith(
    "/checkout",
    expect.stringContaining("limit 40"),
    expect.any(Number),
    expect.any(Number),
    expect.any(AbortSignal),
  );
  expect(reports).toHaveLength(1);
  expect(reports[0]).not.toHaveProperty("logs");
  grant.release();
  expect(await host.agent(grant.token, query, signal)).toMatchObject({
    kind: "Changed",
  });
  expect(client.start).toHaveBeenCalledOnce();
  host.prune(new Set());
  expect(host.grant("a", report)).toBeUndefined();
});

it("stops a running query when access is revoked and discards partial results", async () => {
  const started = Promise.withResolvers<void>();

  const { host, client, enable } = fixture({
    poll: async () => {
      started.resolve();

      return { ...metadata, status: "Running", results: [] };
    },
  });

  await enable();
  const report = vi.fn();
  const grant = host.grant("a", report);

  if (!grant) throw Error("Expected access");
  const pending = host.agent(grant.token, query, signal);
  await started.promise;
  await host.handle("a", actions.Disconnect.make({}), signal);
  await pending;
  expect(client.stop).toHaveBeenCalledWith("q");
  expect(report).not.toHaveBeenCalled();
  expect(host.grant("a", report)).toBeUndefined();
});

it("rejects account drift and returns safe permission failures", async () => {
  const { host, client, enable } = fixture({
    identity: { ...identity, account: "999999999999" },
  });

  expect(await enable()).toMatchObject({ kind: "Changed" });
  expect(client.start).not.toHaveBeenCalled();
  expect(host.grant("a", vi.fn())).toBeUndefined();

  const denied = fixture({
    start: async () => {
      throw Object.assign(Error("sensitive"), {
        name: "AccessDeniedException",
      });
    },
  });

  const result = await denied.host.handle(
    "a",
    actions.Query.make({ source, query }),
    signal,
  );

  expect(result).toMatchObject({
    kind: "Permission",
    message: expect.stringContaining("logs:StartQuery"),
  });
  expect(JSON.stringify(result)).not.toContain("sensitive");
});

it("removes the grant on expired credentials without leaking the failure text", async () => {
  const { host, enable } = fixture({
    start: async () => {
      throw Object.assign(Error("sensitive"), {
        name: "ExpiredTokenException",
      });
    },
  });

  await enable();
  const report = vi.fn();
  const grant = host.grant("a", report);

  if (!grant) throw Error("Expected access");
  const response = await host.agent(grant.token, query, signal);
  expect(response).toMatchObject({ kind: "Credentials" });
  expect(JSON.stringify(response)).not.toContain("sensitive");
  expect(host.grant("a", report)).toBeUndefined();
  expect(report).not.toHaveBeenCalled();
});

const incidentEnd = Date.parse("2026-03-08T00:05:00Z") / 1000;

const inspect = actions.Inspect.make({
  source,
  window: { minutes: 5, end: incidentEnd },
});

function log(time: string, message: string) {
  return [
    { field: "@timestamp", value: time },
    { field: "@message", value: message },
    { field: "@logStream", value: "checkout/a" },
  ];
}

it("uses a single bounded scan across midnight and masks incident evidence", async () => {
  const { host, client } = fixture({
    poll: async () => ({
      ...metadata,
      status: "Complete",
      statistics: { bytesScanned: 500 },
      results: [
        log("2026-03-08 00:04:59.999", "Timeout password=secret"),
        log(String((incidentEnd - 300) * 1000), "Warn"),
        log("2026-03-07 23:55:00.000", "Info"),
      ],
    }),
  });

  const result = await host.handle("a", inspect, signal);
  expect(client.start).toHaveBeenCalledExactlyOnceWith(
    source.group,
    expect.stringContaining("sort @timestamp desc | limit 1001"),
    incidentEnd - 600,
    incidentEnd - 1,
    expect.any(AbortSignal),
  );
  expect(result).toMatchObject({
    snapshot: {
      end: incidentEnd,
      minutes: 5,
      truncated: false,
      scanned: 500,
      events: [
        {
          time: incidentEnd * 1000 - 1,
          stream: "checkout/a",
          message: "Timeout password=[redacted]",
        },
        { time: (incidentEnd - 300) * 1000 },
        { time: (incidentEnd - 600) * 1000 },
      ],
    },
  });
  expect(client.close).toHaveBeenCalledOnce();
});

it.each([1000, 1001])(
  "distinguishes a complete window from a capped sample at %i events",
  async (size) => {
    const { host } = fixture({
      poll: async () => ({
        ...metadata,
        status: "Complete",
        results: Array.from({ length: size }, () =>
          log("2026-03-08 00:04:00.100", "OK"),
        ),
      }),
    });

    const result = await host.handle("a", inspect, signal);

    if (!AwsReply.guards.Incident(result))
      throw Error("Expected incident snapshot");
    expect(result.snapshot.truncated).toBe(size > 1000);
    expect(result.snapshot.events).toHaveLength(1000);
    expect(result.snapshot.scanned).toBeNull();
  },
);

it("rejects invalid time ranges before scanning and fails closed on malformed events", async () => {
  const { host, client } = fixture({
    poll: async () => ({
      ...metadata,
      status: "Complete",
      results: [log("not a timestamp", "oops")],
    }),
  });

  for (const end of [
    incidentEnd + 1,
    Math.floor(Date.now() / 60000) * 60 + 120,
  ]) {
    expect(
      await host.handle(
        "a",
        actions.Inspect.make({ source, window: { minutes: 5, end } }),
        signal,
      ),
    ).toMatchObject({ kind: "Query" });
  }

  expect(client.start).not.toHaveBeenCalled();
  expect(await host.handle("a", inspect, signal)).toMatchObject({
    kind: "Query",
  });
});

it("publishes only numeric incident data and binds local log reads to the current thread approval", async () => {
  const { host, client, enable } = fixture({
    poll: async () => ({
      ...metadata,
      status: "Complete",
      results: [
        log(
          "2026-03-08 00:04:59.999",
          '{"level":"error","message":"Private log","durationMs":2300,"requestId":"req-private"}',
        ),
        log("2026-03-07 23:59:51.000", '{"durationMs":700}'),
      ],
    }),
  });

  const published = vi.fn();
  await enable();
  const grant = host.grant("a", vi.fn(), published);

  if (!grant) throw Error("Expected access");

  const reply = await host.agent(
    grant.token,
    { mode: "Incident", minutes: 5, end: incidentEnd },
    signal,
  );

  if (!AwsReply.guards.Incident(reply) || !reply.id)
    throw Error("Expected incident");
  expect(published).toHaveBeenCalledOnce();
  const chart = published.mock.calls[0][0];
  expect(chart.id).toBe(reply.id);
  expect(chart.bins[4]).toMatchObject({
    p95: 2300,
    previousP95: 700,
    errors: 1,
  });
  expect(JSON.stringify(chart)).not.toMatch(
    /Private log|req-private|checkout\/a/,
  );
  grant.release();
  const action = actions.Snapshot.make({ id: reply.id });
  expect(AwsReply.guards.Error(await host.handle("b", action, signal))).toBe(
    true,
  );
  expect(AwsReply.guards.Incident(await host.handle("a", action, signal))).toBe(
    true,
  );
  const next = host.grant("a", vi.fn());

  if (!next) throw Error("Expected follow-up access");

  const read = () =>
    host.agent(next.token, { mode: "Read", id: action.id }, signal);

  expect(AwsReply.guards.Incident(await read())).toBe(true);
  expect(client.start).toHaveBeenCalledOnce();
  await host.handle("a", actions.Disconnect.make({}), signal);
  await enable();
  expect(AwsReply.guards.Error(await host.handle("a", action, signal))).toBe(
    true,
  );
  expect(AwsReply.guards.Error(await read())).toBe(true);
});

it("keeps optional sources off by default and bounds reports to the current thread and connection", async () => {
  const { host, client, enable } = fixture();
  await enable();
  const publish = vi.fn();
  const grant = host.grant("a", vi.fn(), vi.fn(), publish);

  if (!grant) throw Error("Missing grant");

  const request = {
    mode: "Visualize",
    views: ["Infrastructure", "Trace", "Costs"],
    minutes: 5,
    end: null,
  } as const;

  const reply = await host.agent(grant.token, request, signal);

  if (!AwsReply.guards.Visuals(reply)) throw Error("Missing report");
  expect(reply.report.plots.map((p) => p.kind)).toEqual([
    "Notice",
    "Notice",
    "Notice",
  ]);
  expect(publish).toHaveBeenCalledWith(reply.report.id);
  expect(client.cloud.metrics).not.toHaveBeenCalled();
  expect(client.cloud.trace).not.toHaveBeenCalled();
  expect(client.cloud.costs).not.toHaveBeenCalled();
  expect(client.start).not.toHaveBeenCalled();
  const action = actions.Report.make({ id: reply.report.id });
  expect(await host.handle("b", action, signal)).toMatchObject({
    kind: "Unavailable",
  });
  expect(await host.handle("a", action, signal)).toEqual(reply);

  for (let i = 0; i < 5; i++) await host.agent(grant.token, request, signal);
  expect(await host.handle("a", action, signal)).toMatchObject({
    kind: "Unavailable",
  });
  await enable();
  expect(await host.agent(grant.token, request, signal)).toMatchObject({
    kind: "Changed",
  });
});

it("uses the approved resource, account and trace only, with per-view failures", async () => {
  const { host, client } = fixture();
  const trace = "1-65a10000-0123456789abcdef01234567";

  const approved = AwsSource.make({
    ...source,
    trace,
    costs: true,
    resource: { service: "CloudFront", name: "distribution" },
  });

  await host.handle("a", actions.Enable.make({ source: approved }), signal);
  const grant = host.grant("a", vi.fn());

  if (!grant) throw Error("Missing grant");
  vi.mocked(client.cloud.metrics).mockRejectedValueOnce(
    Object.assign(Error("sensitive"), { name: "AccessDeniedException" }),
  );

  const reply = await host.agent(
    grant.token,
    {
      mode: "Visualize",
      views: ["Infrastructure", "Trace", "Costs"],
      minutes: 30,
      end: null,
    },
    signal,
  );

  if (!AwsReply.guards.Visuals(reply)) throw Error("Missing report");
  expect(reply.report.plots[0].note).toMatch(/denied cloudwatch:GetMetricData/);
  expect(JSON.stringify(reply)).not.toContain("sensitive");
  expect(client.cloud.trace).toHaveBeenCalledWith(
    trace,
    expect.any(AbortSignal),
  );
  expect(client.cloud.metrics).toHaveBeenCalledWith(
    expect.objectContaining({
      MetricDataQueries: expect.arrayContaining([
        expect.objectContaining({
          MetricStat: expect.objectContaining({
            Metric: expect.objectContaining({
              Dimensions: [
                { Name: "DistributionId", Value: "distribution" },
                { Name: "Region", Value: "Global" },
              ],
            }),
          }),
        }),
      ]),
    }),
    true,
    expect.any(AbortSignal),
  );
  expect(client.cloud.costs).toHaveBeenCalledWith(
    expect.objectContaining({
      Filter: {
        Dimensions: { Key: "LINKED_ACCOUNT", Values: [identity.account] },
      },
    }),
    expect.any(AbortSignal),
  );
});
