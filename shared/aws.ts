import { Schema as S } from "effect";

import { Resource, Report, views } from "./observability.ts";

const name = S.NonEmptyString.check(
  S.isMaxLength(256),
  S.isPattern(/^[^\p{Cc}]+$/u),
);

export const AwsProfile = S.Struct({ name, region: S.String, sso: S.Boolean });

export type AwsProfile = typeof AwsProfile.Type;

export const AwsTarget = S.Struct({
  profile: name,
  region: S.String.check(
    S.isPattern(/^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/),
    S.isMaxLength(48),
  ),
});

export type AwsTarget = typeof AwsTarget.Type;

export const AwsIdentity = S.Struct({
  ...AwsTarget.fields,
  account: S.String.check(S.isPattern(/^\d{12}$/)),
  arn: S.NonEmptyString,
  principal: S.NonEmptyString,
});

export type AwsIdentity = typeof AwsIdentity.Type;

const group = S.String.check(S.isPattern(/^[\w.\-/#]{1,512}$/));

export const AwsSource = S.Struct({
  ...AwsIdentity.fields,
  group,
  resource: S.optionalKey(Resource),
  trace: S.optionalKey(
    S.String.check(S.isPattern(/^1-[0-9a-f]{8}-[0-9a-f]{24}$/)),
  ),
  costs: S.optionalKey(S.Boolean),
  costTag: S.optionalKey(
    S.NonEmptyString.check(S.isMaxLength(128), S.isPattern(/^[^\p{Cc}]+$/u)),
  ),
});

export type AwsSource = typeof AwsSource.Type;

export const modes = ["Trend", "Errors", "Recent"] as const;
export const windows = [15, 30, 60, 120] as const;

export const AwsQuery = S.Struct({
  mode: S.Literals(modes),
  minutes: S.Literals(windows),
});

export type AwsQuery = typeof AwsQuery.Type;

export const AwsSummary = S.Struct({
  ...AwsQuery.fields,
  group,
  region: S.String,
  end: S.Int,
  count: S.Int,
  scanned: S.Number,
  buckets: S.Array(S.Int).check(S.isMaxLength(120)),
});

export type AwsSummary = typeof AwsSummary.Type;

export const AwsResult = S.Struct({
  summary: AwsSummary,
  logs: S.Array(
    S.Struct({ time: S.String, message: S.String.check(S.isMaxLength(800)) }),
  ).check(S.isMaxLength(40)),
});

export type AwsResult = typeof AwsResult.Type;

export const IncidentWindow = S.Struct({
  minutes: S.Literals([5, ...windows]),
  end: S.NullOr(
    S.Int.check(S.isBetween({ minimum: 946684800, maximum: 4102444800 })),
  ),
});

export const IncidentLog = S.Struct({
  time: S.Int,
  stream: S.String.check(S.isMaxLength(512)),
  message: S.String.check(S.isMaxLength(800)),
});

export type IncidentLog = typeof IncidentLog.Type;

export const Incident = S.Struct({
  group,
  region: S.String,
  end: S.Int,
  minutes: IncidentWindow.fields.minutes,
  scanned: S.NullOr(S.Number),
  truncated: S.Boolean,
  events: S.Array(IncidentLog).check(S.isMaxLength(1000)),
});

export type Incident = typeof Incident.Type;

export const IncidentChart = S.Struct({
  id: S.String,
  group,
  region: S.String,
  end: S.Int,
  minutes: IncidentWindow.fields.minutes,
  scanned: S.NullOr(S.Number),
  truncated: S.Boolean,
  bins: S.Array(
    S.Struct({
      time: S.Int,
      errors: S.Int,
      events: S.Int,
      p95: S.NullOr(S.Number),
      previous: S.Int,
      previousP95: S.NullOr(S.Number),
      incomplete: S.Boolean,
    }),
  ).check(S.isMinLength(1), S.isMaxLength(120)),
});

export type IncidentChart = typeof IncidentChart.Type;

export const VisualRequest = S.Struct({
  mode: S.Literal("Visualize"),
  ...IncidentWindow.fields,
  views: S.Array(S.Literals(views)).check(S.isMinLength(1), S.isMaxLength(3)),
});

export type VisualRequest = typeof VisualRequest.Type;

export const AwsAgentQuery = S.Union([
  VisualRequest,
  S.Struct({ mode: S.Literal("ReadReport"), id: S.String }),
  AwsQuery,
  S.Struct({ mode: S.Literal("Incident"), ...IncidentWindow.fields }),
  S.Struct({ mode: S.Literal("Read"), id: S.NullOr(S.String) }),
]);

export type AwsAgentQuery = typeof AwsAgentQuery.Type;

export const AwsAction = S.TaggedUnion({
  Profiles: {},
  Snapshot: { id: S.String },
  Report: { id: S.String },
  Connect: { target: AwsTarget },
  Login: { target: AwsTarget },
  Groups: { identity: AwsIdentity, prefix: S.String.check(S.isMaxLength(512)) },
  Inspect: { source: AwsSource, window: IncidentWindow },
  Query: { source: AwsSource, query: AwsQuery },
  Enable: { source: AwsSource },
  Disconnect: {},
});

export type AwsAction = typeof AwsAction.Type;

export const AwsRequest = S.Struct({ id: S.String, action: AwsAction });

export const AwsFailure = S.Literals([
  "Credentials",
  "Permission",
  "Timeout",
  "Changed",
  "Query",
  "Unavailable",
]);

export type AwsFailure = typeof AwsFailure.Type;

export const AwsReply = S.TaggedUnion({
  Profiles: {
    items: S.Array(AwsProfile),
    enabled: S.NullOr(AwsSource),
    cli: S.Boolean,
  },
  Connected: { identity: AwsIdentity },
  Groups: { items: S.Array(group), more: S.Boolean },
  Incident: { snapshot: Incident, id: S.optionalKey(S.String) },
  Visuals: { report: Report },
  Result: { result: AwsResult },
  Access: { enabled: S.NullOr(AwsSource) },
  Error: { kind: AwsFailure, message: S.String },
});

export type AwsReply = typeof AwsReply.Type;

// Temporary role credentials can acquire a different session name on every call.
function role(arn: string) {
  return arn.replace(/(:assumed-role\/[^/]+)\/[^/]+$/, "$1");
}

export function sameIdentity(a: AwsIdentity, b: AwsIdentity) {
  return (
    a.profile === b.profile &&
    a.region === b.region &&
    a.account === b.account &&
    role(a.arn) === role(b.arn) &&
    a.principal === b.principal
  );
}
