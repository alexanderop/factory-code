import { Option, Schema as S } from "effect";
import type { Incident, IncidentLog } from "./aws.ts";

export const levels = ["Error", "Warning", "Other"] as const;

export type Level = (typeof levels)[number];

const value = S.optionalKey(S.Union([S.String, S.Number, S.Null]));

const fields = S.Struct({
  level: value,
  severity: value,
  logLevel: value,
  message: value,
  msg: value,
  errorType: value,
  requestId: value,
  request_id: value,
  traceId: value,
  trace_id: value,
  statusCode: value,
  durationMs: value,
  latencyMs: value,
  duration_ms: value,
});

const decode = S.decodeUnknownOption(S.fromJsonString(fields));

export function classify(log: IncidentLog) {
  // The server masks common secrets before any data reaches the browser.
  // A masked JSON string value can arrive as an unquoted [redacted] marker.
  const event = log.message.trimStart().startsWith("{")
    ? Option.getOrUndefined(
        decode(
          log.message.replace(
            /(:\s*)\[redacted\](?=\s*[,}])/g,
            '$1"[redacted]"',
          ),
        ),
      )
    : undefined;

  const message = String(event?.message ?? event?.msg ?? log.message);
  const hint = String(event?.level ?? event?.logLevel ?? event?.severity ?? "");

  const level: Level =
    Number(event?.statusCode) >= 500 ||
    event?.errorType ||
    /^(error|fatal|critical)$/i.test(hint) ||
    (!hint && /\b(error|exception|fatal|timeout|failed)\b/i.test(message))
      ? "Error"
      : /^(warn|warning)$/i.test(hint) ||
          (!hint && /\bwarn(ing)?\b/i.test(message))
        ? "Warning"
        : "Other";

  const requestId = String(
    event?.requestId ??
      event?.request_id ??
      event?.traceId ??
      event?.trace_id ??
      "",
  );

  const delay = event?.durationMs ?? event?.duration_ms ?? event?.latencyMs;
  const latency = delay == null || !String(delay).trim() ? NaN : Number(delay);

  const pattern =
    String(event?.errorType || message)
      .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, "…")
      .replace(/\b(?:req[-_][\w-]+|\d+)\b/gi, "…")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100) || "Unlabelled error";

  return {
    ...log,
    level,
    requestId,
    pattern,
    latency: Number.isFinite(latency) && latency >= 0 ? latency : null,
    title: message,
  };
}

export type Row = ReturnType<typeof classify>;

export function analyze(snapshot: Incident) {
  const { minutes, end } = snapshot;
  const start = end / 60 - minutes;

  const oldest = snapshot.truncated
    ? Math.min(...snapshot.events.map((e) => e.time))
    : -Infinity;

  const bins = Array.from({ length: minutes }, (_, i) => ({
    time: (start + i) * 60000,
    incomplete: (start + i) * 60000 <= oldest,
    Error: 0,
    Warning: 0,
    Other: 0,
    previous: 0,
    delays: Array<number>(),
    previousDelays: Array<number>(),
  }));

  const patterns = new Map<
    string,
    { name: string; count: number; previous: number }
  >();

  const rows: Row[] = [];
  const requestCounts = new Map<string, number>();
  const totals = { Error: 0, Warning: 0, Other: 0 };
  let previous = 0;
  const latencies: number[] = [];

  for (const raw of snapshot.events) {
    const row = classify(raw);
    const index = Math.floor(row.time / 60000) - start;
    const prior = index < 0;
    const bin = bins[prior ? index + minutes : index];

    if (!bin) continue;

    if (row.level === "Error") {
      const group = patterns.get(row.pattern) ?? {
        name: row.pattern,
        count: 0,
        previous: 0,
      };

      if (prior) {
        bin.previous++;
        previous++;
        group.previous++;
      } else group.count++;
      patterns.set(row.pattern, group);
    }

    if (prior) {
      if (row.latency !== null) bin.previousDelays.push(row.latency);
      continue;
    }

    bin[row.level]++;
    totals[row.level]++;
    rows.push(row);

    if (row.requestId)
      requestCounts.set(
        row.requestId,
        (requestCounts.get(row.requestId) ?? 0) + 1,
      );

    if (row.latency !== null) {
      latencies.push(row.latency);
      bin.delays.push(row.latency);
    }
  }

  const peak = bins.reduce((a, b) => (a.Error >= b.Error ? a : b));

  const groups = Array.from(patterns.values())
    .filter((g) => g.count > 0)
    .sort((a, b) => b.count - a.count);

  return {
    rows,
    requestCounts,
    bins: bins.map((bin) => ({
      ...bin,
      p95: percentile(bin.delays),
      previousP95: percentile(bin.previousDelays),
    })),
    totals,
    previous,
    peak,
    groups,
    latencies,
  };
}

export function percentile(values: readonly number[]) {
  return (
    values.toSorted((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] ??
    null
  );
}

export function clock(time: number) {
  return new Date(time).toISOString().slice(11, 16);
}

// Keep messages, IDs, stream names and pattern text out of persisted charts.
export function chart(id: string, snapshot: Incident) {
  const { group, region, end, minutes, scanned, truncated } = snapshot;

  return {
    id,
    group,
    region,
    end,
    minutes,
    scanned,
    truncated,
    bins: analyze(snapshot).bins.map((b) => ({
      time: b.time,
      errors: b.Error,
      events: b.Error + b.Warning + b.Other,
      p95: b.p95,
      previous: b.previous,
      previousP95: b.previousP95,
      incomplete: b.incomplete,
    })),
  };
}
