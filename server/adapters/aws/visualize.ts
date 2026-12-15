import { Effect } from "effect";
import type { AwsSource, VisualRequest } from "../../../shared/aws.ts";
import { Report, type Plot, type View } from "../../../shared/observability.ts";
import { aggregate, aggregateQueries, notice } from "./aggregates.ts";
import { metricPlot, metricRequest } from "./metrics.ts";
import { costPlot, costRequest, tracePlots } from "./sources.ts";
import { execute, failure, request, type Connection } from "./query.ts";

function checked(view: View, make: () => Plot) {
  return Effect.try({
    try: make,
    catch: () =>
      failure({
        kind: "Query",
        message:
          "Incomplete or invalid data for " +
          view +
          ". Check the selected source.",
      }),
  });
}

export const visualize = Effect.fn("CloudWatch.visualize")(function* (
  client: Connection,
  source: AwsSource,
  query: VisualRequest,
) {
  const now = Math.floor(Date.now() / 60000) * 60;
  const end = query.end ?? now;

  if (end > now || end % 60 !== 0)
    return yield* Effect.fail(
      failure({ kind: "Query", message: "Choose a past UTC minute." }),
    );
  const { minutes } = query;
  const window = { minutes, end };
  const expressions = aggregateQueries(window);
  const { cloud } = client;
  const { resource, trace, account } = source;
  let traces: ReturnType<typeof tracePlots> | undefined;
  let scanned: number | null = 0;

  const load = Effect.fn("CloudWatch.view")(function* (view: View) {
    if (view === "Infrastructure") {
      if (!resource || !cloud)
        return notice(
          view,
          "Choose a service and resource under Optional sources in CloudWatch to allow metric reads.",
        );

      const data = yield* request("cloudwatch:GetMetricData", (s) =>
        cloud.metrics(
          metricRequest(resource, window),
          resource.service === "CloudFront",
          s,
        ),
      );

      return yield* checked(view, () => metricPlot(resource, window, data));
    }

    if (view === "Costs") {
      if (!source.costs || !cloud)
        return notice(
          view,
          "Allow Cost Explorer under Optional sources in CloudWatch to compare service spend.",
        );

      if (Math.floor(end / 86400) !== Math.floor(now / 86400))
        return notice(
          view,
          "Cost access covers the last 14 completed UTC days only. Use the current window.",
        );

      const data = yield* request("ce:GetCostAndUsage", (s) =>
        cloud.costs(costRequest(account, now, source.costTag), s),
      );

      return yield* checked(view, () =>
        costPlot(account, now, data, source.costTag),
      );
    }

    if (view === "Trace" || view === "Dependencies") {
      if (!trace || !cloud)
        return notice(
          view,
          "Enter an X-Ray trace ID under Optional sources in CloudWatch to allow this lookup.",
        );

      if (traces) return traces[view];

      const data = yield* request("xray:BatchGetTraces", (s) =>
        cloud.trace(trace, s),
      );

      return yield* checked(view, () => {
        traces = tracePlots(trace, data);

        return traces[view];
      });
    }

    const compare =
      view === "NewErrors" || view === "Business" || view === "Anomalies";

    const data = yield* execute(
      client,
      source,
      expressions[view],
      end - minutes * (compare ? 120 : 60),
      end,
    );

    const bytes = data.statistics?.bytesScanned;
    scanned = scanned === null || bytes === undefined ? null : scanned + bytes;

    return yield* checked(view, () => aggregate(view, window, data));
  });

  const plots = yield* Effect.forEach([...new Set(query.views)], (view) =>
    load(view).pipe(
      Effect.catch((error) => {
        if (error.kind === "Credentials" || error.kind === "Changed")
          return Effect.fail(error);
        scanned = null;

        return Effect.succeed(notice(view, error.message));
      }),
    ),
  );

  return Report.make({
    id: crypto.randomUUID(),
    group: source.group,
    region: source.region,
    ...window,
    scanned,
    plots,
  });
});
