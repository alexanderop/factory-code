import type { GetQueryResultsCommandOutput } from "@aws-sdk/client-cloudwatch-logs";
import type { Plot, Row, View } from "../../../shared/observability.ts";
import { clean } from "../agents/activity.ts";

export type Window = { end: number; minutes: number };

export function ticks({ end, minutes }: Window) {
  return Array.from({ length: minutes }, (_, i) =>
    new Date((end / 60 - minutes + i) * 60000).toISOString().slice(11, 16),
  );
}

export function notice(view: View, note: string): Plot {
  return { view, title: view, kind: "Notice", note, columns: [], rows: [] };
}

const minute = "floor(toMillis(@timestamp) / 60000) as minute";

const http =
  "fields toNumber(coalesce(statusCode, http.status_code, status, response.statusCode)) as httpCode | filter httpCode >= 100 and httpCode < 600 | ";

const counts =
  "count(*) as hits, sum(if(httpCode >= 500, 1, 0)) as failed, sum(if(httpCode >= 400 and httpCode < 500, 1, 0)) as clientErrors";

const error =
  'level in ["ERROR","error","FATAL","fatal"] or ispresent(errorType) or @message like /(?i)(exception|timeout|fatal|\\berror\\b)/';

const latency =
  "fields toNumber(coalesce(durationMs, latencyMs, duration_ms, @duration)) as elapsed | filter elapsed >= 0 | ";

const ranked = " | sort hits desc | limit 21";

export function aggregateQueries({ end, minutes }: Window) {
  const current = "toMillis(@timestamp) >= " + (end - minutes * 60) * 1000;

  const compare =
    "stats sum(if(" +
    current +
    ",1,0)) as hits, sum(if(" +
    current +
    ",0,1)) as prior by category | fields hits, prior, abs(hits - prior) as difference | sort difference desc | limit 21";

  return {
    Traffic:
      http +
      "stats " +
      counts +
      ", sum(if(httpCode >= 200 and httpCode < 300, 1, 0)) as success, sum(if(httpCode >= 300 and httpCode < 400, 1, 0)) as redirected by " +
      minute,
    Endpoints:
      http +
      "fields coalesce(routeKey, http.route, route, endpoint) as category | filter ispresent(category) | stats " +
      counts +
      " by category" +
      ranked,
    Releases:
      http +
      "fields coalesce(release, version, service.version, functionVersion) as category, toNumber(coalesce(durationMs, latencyMs, duration_ms, @duration)) as elapsed | filter ispresent(category) | stats " +
      counts +
      ", pct(elapsed,95) as latency by category" +
      ranked,
    NewErrors:
      "filter " +
      error +
      " | fields coalesce(errorType, error.type, exception.type, errorCode, errorMessage, message, @message) as category | " +
      compare,
    Business:
      "fields coalesce(businessEvent,eventType,event) as category | filter category like /(?i)(payment[._ -]?failed|failed[._ -]?payment|registration[._ -]?failed|failed[._ -]?registration|checkout[._ -]?abandoned|abandoned[._ -]?checkout)/ | " +
      compare,
    Latency:
      latency +
      "stats count(*) as hits by " +
      minute +
      ", if(elapsed < 100,0,if(elapsed < 250,1,if(elapsed < 500,2,if(elapsed < 1000,3,if(elapsed < 2500,4,5))))) as band",
    Deployments:
      "fields coalesce(eventType,event) as action | stats sum(if(" +
      error +
      ',1,0)) as failed, sum(if(action in ["deploy","deployment","deployment_completed","DeploymentSucceeded"],1,0)) as deployed by ' +
      minute,
    Anomalies: "stats sum(if(" + error + ",1,0)) as failed by " + minute,
    ColdStarts:
      'filter @type = "REPORT" | parse @message /Init Duration: (?<initMs>[0-9.]+) ms/ | stats count(*) as hits, count(initMs) as cold, pct(toNumber(initMs),95) as init, pct(@duration,95) as duration, max(@maxMemoryUsed)/1048576 as memory, max(@memorySize)/1048576 as configured by ' +
      minute,
    SlowQueries:
      "parse @message /Query_time: (?<secondsElapsed>[0-9.]+)/ | fields coalesce(toNumber(slowQueryMs),toNumber(secondsElapsed)*1000) as slowMs | filter slowMs >= 0 | stats count(*) as hits, pct(slowMs,95) as latency, max(slowMs) as longest by " +
      minute,
  };
}

export type Aggregate = keyof ReturnType<typeof aggregateQueries>;

const hints: Record<Aggregate, string> = {
  Traffic:
    "Requires one HTTP completion record per request with numeric status or statusCode.",
  Endpoints:
    "Requires HTTP status and routeKey, http.route, route or endpoint.",
  Releases: "Requires HTTP status and a release, version or functionVersion.",
  NewErrors: "No matching error logs in either window.",
  Business:
    "Requires explicit payment_failed, registration_failed or checkout_abandoned events.",
  Latency:
    "Requires durationMs, latencyMs, duration_ms or Lambda @duration in milliseconds.",
  Deployments: "Requires eventType or event with a deployment marker.",
  Anomalies:
    "Requires logs in both windows and at least five prior minute samples.",
  ColdStarts: "Requires Lambda REPORT records in the approved group.",
  SlowQueries:
    "Requires RDS slow logs with Query_time in seconds or slowQueryMs.",
};

function number(value: string | undefined) {
  if (!value?.trim()) return null;
  const n = Number(value);

  return Number.isFinite(n) && n >= 0 ? n : null;
}

function required(value: string | undefined) {
  const n = number(value);

  if (n === null) throw Error("Invalid aggregate");

  return n;
}

function rate(errors: number, hits: number) {
  if (errors > hits) throw Error("Invalid count");

  return hits ? (100 * errors) / hits : null;
}

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(values.length / 2);

  return (sorted[mid] + sorted[Math.floor((values.length - 1) / 2)]) / 2;
}

export function aggregate(
  view: Aggregate,
  window: Window,
  data: GetQueryResultsCommandOutput,
): Plot {
  const records = (data.results ?? []).map((row) =>
    Object.fromEntries(row.map((f) => [f.field, f.value])),
  );

  const missing = notice(view, hints[view]);

  if (!records.length) return missing;

  if (
    view === "Endpoints" ||
    view === "Releases" ||
    view === "NewErrors" ||
    view === "Business"
  ) {
    const comparison = view === "Business" || view === "NewErrors";

    const rows: Row[] = records.slice(0, 20).map((r) => {
      const label = clean(r.category ?? "").slice(0, 120) || "Unlabelled";
      const hits = required(r.hits);

      if (comparison) {
        const prior = required(r.prior);

        const detail = !prior
          ? "New"
          : !hits
            ? "Resolved"
            : hits > prior
              ? "Increasing"
              : hits < prior
                ? "Decreasing"
                : "Unchanged";

        return { label, detail, values: [hits, prior, hits - prior] };
      }

      const failed = required(r.failed);

      const values = [
        rate(failed, hits),
        hits,
        failed,
        required(r.clientErrors),
      ];

      if (view === "Releases") values.push(number(r.latency));

      return { label, values };
    });

    const titles = {
      Endpoints: "Endpoint breakdown",
      Releases: "Release comparison",
      NewErrors: "Error patterns",
      Business: "Business impact",
    };

    return {
      view,
      kind: "Ranking",
      title: titles[view],
      columns: comparison
        ? ["Current", "Previous", "Change"]
        : [
            "5xx %",
            "Requests",
            "5xx",
            "4xx",
            ...(view === "Releases" ? ["p95 ms"] : []),
          ],
      rows,
      note:
        (comparison
          ? (view === "Business"
              ? "Explicit business events, not unique customers. "
              : "Error type or exact message. ") +
            "Compared with the preceding " +
            window.minutes +
            " minutes."
          : "One completion record per request assumed. Failure rate counts 5xx responses.") +
        (records.length > 20
          ? " Top 20 by " + (comparison ? "absolute change." : "volume.")
          : ""),
    };
  }

  const { minutes, end } = window;

  const slots = records.map((r) => ({
    r,
    i: required(r.minute) - end / 60 + minutes,
  }));

  if (
    slots.some(
      ({ i }) =>
        !Number.isInteger(i) ||
        i >= minutes ||
        i < (view === "Anomalies" ? -minutes : 0),
    )
  )
    throw Error("Outside window");
  const columns = ticks(window);
  const base = { view, columns, kind: "Timeline" as const };
  const current = slots.filter(({ i }) => i >= 0);

  if (!current.length) return missing;

  if (view === "Latency") {
    const rows = [
      "<100",
      "100–249",
      "250–499",
      "500–999",
      "1000–2499",
      "≥2500",
    ].map((label) => ({
      label: label + " ms",
      values: Array<number | null>(minutes).fill(null),
    }));

    for (const { i, r } of current) {
      for (const row of rows) row.values[i] ??= 0;
      rows[required(r.band)].values[i] = required(r.hits);
    }

    return {
      ...base,
      kind: "Heatmap",
      title: "Latency distribution",
      note: "Duration samples per minute. More saturated cells indicate more samples.",
      rows,
    };
  }

  const series = (
    key: string,
    label: string,
    unit = "",
    ratio = false,
  ): Row => {
    const values = Array<number | null>(minutes).fill(null);

    for (const { r, i } of current)
      values[i] = ratio
        ? rate(required(r[key]), required(r.hits))
        : number(r[key]);

    return { label, unit, values };
  };

  if (view === "Traffic")
    return {
      ...base,
      title: "Request volume & failure rate",
      note: "5xx responses divided by HTTP completion records. Assumes one per request.",
      rows: [
        series("hits", "Requests"),
        series("failed", "Failure rate", "%", true),
        series("failed", "5xx"),
        series("clientErrors", "4xx"),
        series("success", "2xx"),
        series("redirected", "3xx"),
      ],
    };

  if (view === "ColdStarts")
    return {
      ...base,
      title: "Lambda execution",
      note: "Cold starts identified by Init Duration in REPORT records.",
      rows: [
        series("cold", "Cold starts"),
        series("cold", "Cold start rate", "%", true),
        series("init", "Init p95", "ms"),
        series("duration", "Duration p95", "ms"),
        series("memory", "Peak memory", "MiB"),
        series("configured", "Configured", "MiB"),
      ],
    };

  if (view === "SlowQueries")
    return {
      ...base,
      title: "Slow database queries",
      note: "Recorded slow queries only. SQL text excluded.",
      rows: [
        series("hits", "Slow queries"),
        series("latency", "Duration p95", "ms"),
        series("longest", "Longest", "ms"),
      ],
    };
  const rows = [series("failed", "Error logs")];

  if (view === "Deployments") {
    const markers = current
      .filter(({ r }) => required(r.deployed) > 0)
      .map(({ i, r }) => ({
        index: i,
        label: r.deployed + " deployment event(s)",
      }));

    if (!markers.length) return missing;

    return {
      ...base,
      title: "Errors around deployments",
      note: "Vertical markers show deployment events. Timing alone cannot establish cause.",
      rows,
      markers,
    };
  }

  const prior = slots
    .filter(({ i }) => i < 0)
    .map(({ r }) => required(r.failed));

  if (prior.length < 5) return missing;
  const center = median(prior);

  const margin = Math.max(
    1,
    3 * 1.4826 * median(prior.map((n) => Math.abs(n - center))),
  );

  const expected = { low: Math.max(0, center - margin), high: center + margin };

  return {
    ...base,
    title: "Unusual error volume",
    note:
      "Expected range from " +
      prior.length +
      " prior minutes with data, median ± 3 scaled median absolute deviations (minimum margin 1).",
    rows,
    expected,
  };
}
