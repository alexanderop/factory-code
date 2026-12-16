import { Schema as S } from "effect";

export const services = [
  "Lambda",
  "API Gateway",
  "ECS",
  "RDS",
  "SQS",
  "DynamoDB",
  "CloudFront",
] as const;

export const resources = {
  Lambda: "Function name",
  "API Gateway": "REST API name",
  ECS: "Cluster/service",
  RDS: "DB instance identifier",
  SQS: "Queue name",
  DynamoDB: "Table name",
  CloudFront: "Distribution ID",
};

export const Resource = S.Struct({
  service: S.Literals(services),
  name: S.NonEmptyString.check(
    S.isMaxLength(256),
    S.isPattern(/^[^\p{Cc}]+$/u),
  ),
}).check(
  S.makeFilter((r) => r.service !== "ECS" || /^[^/]+\/[^/]+$/.test(r.name)),
);

export type Resource = typeof Resource.Type;

export const views = [
  "Traffic",
  "Endpoints",
  "Releases",
  "NewErrors",
  "Latency",
  "Deployments",
  "Anomalies",
  "Business",
  "ColdStarts",
  "SlowQueries",
  "Infrastructure",
  "Trace",
  "Dependencies",
  "Costs",
] as const;

export type View = (typeof views)[number];

const Row = S.Struct({
  label: S.String,
  values: S.Array(S.NullOr(S.Finite)).check(S.isMaxLength(120)),
  unit: S.optionalKey(S.String),
  detail: S.optionalKey(S.String),
  offset: S.optionalKey(S.Finite),
  parent: S.optionalKey(S.Int),
  fault: S.optionalKey(S.Boolean),
});

export type Row = typeof Row.Type;

export const Plot = S.Struct({
  view: S.Literals(views),
  title: S.String,
  note: S.String,
  kind: S.Literals([
    "Timeline",
    "Heatmap",
    "Ranking",
    "Waterfall",
    "Map",
    "Notice",
  ]),
  columns: S.Array(S.String),
  rows: S.Array(Row).check(S.isMaxLength(100)),
  markers: S.optionalKey(S.Array(S.Struct({ index: S.Int, label: S.String }))),
  expected: S.optionalKey(S.Struct({ low: S.Finite, high: S.Finite })),
});

export type Plot = typeof Plot.Type;

export const Report = S.Struct({
  id: S.String,
  group: S.String,
  region: S.String,
  end: S.Int,
  minutes: S.Int,
  scanned: S.NullOr(S.Finite),
  plots: S.Array(Plot).check(S.isMinLength(1), S.isMaxLength(3)),
});

export type Report = typeof Report.Type;
