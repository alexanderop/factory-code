import type {
  GetCostAndUsageCommandInput,
  GetCostAndUsageCommandOutput,
} from "@aws-sdk/client-cost-explorer";
import type { BatchGetTracesCommandOutput } from "@aws-sdk/client-xray";
import { Schema as S } from "effect";
import type { Plot, Row } from "../../../shared/observability.ts";
import { clean } from "../agents/activity.ts";
import { notice } from "./aggregates.ts";

const day = (end: number, ago: number) =>
  new Date((end - 86400 * ago) * 1000).toISOString().slice(0, 10);

export function costRequest(
  account: string,
  end: number,
  tag?: string,
): GetCostAndUsageCommandInput {
  return {
    TimePeriod: { Start: day(end, 14), End: day(end, 0) },
    Granularity: "DAILY",
    Metrics: ["UnblendedCost"],
    Filter: { Dimensions: { Key: "LINKED_ACCOUNT", Values: [account] } },
    GroupBy: tag
      ? [{ Type: "TAG", Key: tag }]
      : [{ Type: "DIMENSION", Key: "SERVICE" }],
  };
}

export function costPlot(
  account: string,
  end: number,
  data: GetCostAndUsageCommandOutput,
  tag?: string,
): Plot {
  const incomplete = notice(
    "Costs",
    "Cost Explorer did not return 14 complete daily groups for the approved account.",
  );

  const days = data.ResultsByTime;

  if (data.NextPageToken || !days || days.length !== 14) return incomplete;
  const services = new Map<string, number[]>();
  let unit = "";

  for (let i = 0; i < 14; i++) {
    const entry = days[i];

    if (
      entry.TimePeriod?.Start !== day(end, 14 - i) ||
      entry.TimePeriod.End !== day(end, 13 - i) ||
      !entry.Groups
    )
      return incomplete;

    for (const group of entry.Groups) {
      const label = group.Keys?.[0];
      const cost = group.Metrics?.UnblendedCost;

      if (
        !label ||
        !cost?.Unit ||
        !cost.Amount?.trim() ||
        !Number.isFinite(Number(cost.Amount)) ||
        (unit && unit !== cost.Unit)
      )
        return incomplete;
      unit = cost.Unit;
      const amounts = services.get(label) ?? [0, 0];
      amounts[i < 7 ? 1 : 0] += Number(cost.Amount);
      services.set(label, amounts);
    }
  }

  if (!services.size) return incomplete;

  const rows = Array.from(services, ([label, [current, prior]]) => ({
    label: clean(
      tag && label.startsWith(tag + "$")
        ? label.slice(tag.length + 1) || "Untagged"
        : label,
    ).slice(0, 100),
    values: [current, prior, current - prior],
  }));

  const top = rows.toSorted((a, b) => b.values[0] - a.values[0]).slice(0, 10);

  const changes = rows
    .toSorted((a, b) => b.values[2] - a.values[2])
    .filter((r) => r.values[2] > 0)
    .slice(0, 10);

  return {
    view: "Costs",
    kind: "Ranking",
    title:
      (tag ? "Workload spend by " + clean(tag) : "Service spend") +
      " · " +
      unit,
    columns: ["Last 7 days", "Prior 7 days", "Change"],
    rows: [...new Set([...top, ...changes])],
    note:
      "Account " +
      account +
      " · all regions · unblended costs, " +
      day(end, 14) +
      " through " +
      day(end, 1) +
      " UTC. Top 10 by spend and increase." +
      (days.some((d) => d.Estimated) ? " Includes estimates." : ""),
  };
}

const Segment = S.Struct({
  id: S.String,
  name: S.String,
  start_time: S.Finite,
  end_time: S.optionalKey(S.Finite),
  parent_id: S.optionalKey(S.String),
  fault: S.optionalKey(S.Boolean),
  error: S.optionalKey(S.Boolean),
  throttle: S.optionalKey(S.Boolean),
  subsegments: S.optionalKey(S.Array(S.Unknown)),
});

type Span = {
  id: string;
  parent: string | undefined;
  label: string;
  start: number;
  end: number;
  fault: boolean;
};

export function tracePlots(
  id: string,
  data: BatchGetTracesCommandOutput,
): Record<"Trace" | "Dependencies", Plot> {
  const trace = data.Traces?.find((t) => t.Id === id);

  if (!trace || data.NextToken || data.UnprocessedTraceIds?.length)
    throw Error("Unavailable trace");
  const spans = new Map<string, Span>();
  let incomplete = !!trace.LimitExceeded;

  function collect(s: typeof Segment.Type, parent?: string, depth = 0) {
    if (depth > 32 || spans.size >= 100) {
      incomplete = true;

      return;
    }

    if (s.end_time !== undefined && s.end_time >= s.start_time) {
      spans.set(s.id, {
        id: s.id,
        parent: s.parent_id ?? parent,
        label: clean(s.name).slice(0, 80),
        start: s.start_time,
        end: s.end_time,
        fault: !!(s.error || s.fault || s.throttle),
      });
    } else incomplete = true;

    for (const child of s.subsegments ?? []) {
      if (S.is(Segment)(child)) collect(child, s.id, depth + 1);
      else incomplete = true;
    }
  }

  for (const segment of trace.Segments ?? []) {
    if (segment.Document)
      collect(S.decodeUnknownSync(S.fromJsonString(Segment))(segment.Document));
    else incomplete = true;
  }

  const sorted = [...spans.values()].toSorted((a, b) => a.start - b.start);

  if (!sorted.length) throw Error("No timed spans");

  const rows: Row[] = sorted.map((s) => {
    const parent = sorted.findIndex((p) => p.id === s.parent);

    if (s.parent && parent === -1) incomplete = true;

    return {
      label: s.label,
      values: [(s.end - s.start) * 1000],
      offset: (s.start - sorted[0].start) * 1000,
      parent,
      fault: s.fault,
    };
  });

  const note =
    "One X-Ray trace · " +
    new Date(sorted[0].start * 1000).toISOString() +
    " · red marks errors or throttles." +
    (incomplete ? " Partial trace. Some spans or parents are missing." : "");

  return {
    Trace: {
      view: "Trace",
      kind: "Waterfall",
      title: "Request waterfall",
      note,
      columns: ["Duration ms"],
      rows,
    },
    Dependencies: {
      view: "Dependencies",
      kind: "Map",
      title: "Service dependencies",
      note,
      columns: ["Duration ms"],
      rows,
    },
  };
}
