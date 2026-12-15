import type {
  GetMetricDataCommandInput,
  GetMetricDataCommandOutput,
} from "@aws-sdk/client-cloudwatch";
import type { Resource, Plot } from "../../../shared/observability.ts";
import { notice, ticks, type Window } from "./aggregates.ts";

type Metric = [
  name: string,
  statistic: string,
  unit?: string,
  namespace?: string,
];

type Definition = {
  namespace: string;
  dimensions: string[];
  metrics: Metric[];
};

const registry: Record<Resource["service"], Definition> = {
  Lambda: {
    namespace: "AWS/Lambda",
    dimensions: ["FunctionName"],
    metrics: [
      ["Invocations", "Sum"],
      ["Errors", "Sum"],
      ["Duration", "p95", "ms"],
      ["Throttles", "Sum"],
    ],
  },
  "API Gateway": {
    namespace: "AWS/ApiGateway",
    dimensions: ["ApiName"],
    metrics: [
      ["Count", "SampleCount"],
      ["4XXError", "Sum"],
      ["5XXError", "Sum"],
      ["Latency", "p95", "ms"],
      ["IntegrationLatency", "p95", "ms"],
    ],
  },
  ECS: {
    namespace: "AWS/ECS",
    dimensions: ["ClusterName", "ServiceName"],
    metrics: [
      ["CPUUtilization", "Average", "%"],
      ["MemoryUtilization", "Average", "%"],
      ["RestartCount", "Sum", "", "ECS/ContainerInsights"],
    ],
  },
  RDS: {
    namespace: "AWS/RDS",
    dimensions: ["DBInstanceIdentifier"],
    metrics: [
      ["DatabaseConnections", "Average"],
      ["CPUUtilization", "Average", "%"],
      ["ReadLatency", "Average", "s"],
      ["WriteLatency", "Average", "s"],
    ],
  },
  SQS: {
    namespace: "AWS/SQS",
    dimensions: ["QueueName"],
    metrics: [
      ["ApproximateNumberOfMessagesVisible", "Average"],
      ["ApproximateAgeOfOldestMessage", "Maximum", "s"],
      ["NumberOfMessagesSent", "Sum"],
      ["NumberOfMessagesReceived", "Sum"],
      ["NumberOfMessagesDeleted", "Sum"],
    ],
  },
  DynamoDB: {
    namespace: "AWS/DynamoDB",
    dimensions: ["TableName"],
    metrics: [
      ["ConsumedReadCapacityUnits", "Sum"],
      ["ConsumedWriteCapacityUnits", "Sum"],
      ["ReadThrottleEvents", "Sum"],
      ["WriteThrottleEvents", "Sum"],
    ],
  },
  CloudFront: {
    namespace: "AWS/CloudFront",
    dimensions: ["DistributionId", "Region"],
    metrics: [
      ["Requests", "Sum"],
      ["CacheHitRate", "Average", "%"],
      ["OriginLatency", "p95", "ms"],
      ["TotalErrorRate", "Average", "%"],
    ],
  },
};

export function metricRequest(
  { service, name }: Resource,
  { end, minutes }: Window,
): GetMetricDataCommandInput {
  const { namespace, dimensions, metrics } = registry[service];
  const values = service === "ECS" ? name.split("/") : [name, "Global"];
  const Dimensions = dimensions.map((Name, i) => ({ Name, Value: values[i] }));

  return {
    StartTime: new Date((end - minutes * 60) * 1000),
    EndTime: new Date(end * 1000),
    MetricDataQueries: metrics.map(
      ([MetricName, Stat, , Namespace = namespace], i) => ({
        Id: "m" + i,
        MetricStat: {
          Metric: { Namespace, MetricName, Dimensions },
          Period: 60,
          Stat,
        },
      }),
    ),
  };
}

export function metricPlot(
  resource: Resource,
  window: Window,
  result: GetMetricDataCommandOutput,
): Plot {
  const { service, name } = resource;
  const { minutes, end } = window;

  const rows = registry[service].metrics.map(([label, stat, unit = ""], i) => {
    const data = result.MetricDataResults?.find((d) => d.Id === "m" + i);
    const values = Array<number | null>(minutes).fill(null);

    if (data?.StatusCode === "Complete" && !result.NextToken) {
      data.Timestamps?.forEach((time, j) => {
        const index = time.getTime() / 60000 - end / 60 + minutes;
        const value = data.Values?.[j];

        if (
          Number.isInteger(index) &&
          index >= 0 &&
          index < minutes &&
          value !== undefined &&
          Number.isFinite(value)
        )
          values[index] = value;
      });
    }

    return {
      label: label.replaceAll(/([a-z])([A-Z])/g, "$1 $2"),
      unit,
      detail: stat,
      values,
    };
  });

  const missing = rows
    .filter((r) => r.values.every((v) => v === null))
    .map((r) => r.label);

  if (missing.length === rows.length)
    return notice(
      "Infrastructure",
      "No complete one-minute metrics for " +
        service +
        " · " +
        name +
        ". Check the resource, region, period and metric settings.",
    );

  return {
    view: "Infrastructure",
    title: service + " · " + name,
    kind: "Timeline",
    columns: ticks(window),
    rows,
    note:
      "One-minute metrics" +
      (service === "CloudFront" ? " · Global via us-east-1" : "") +
      (missing.length ? ". Unavailable — " + missing.join(", ") : ""),
  };
}
