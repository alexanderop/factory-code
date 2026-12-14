import { Effect, Schedule } from "effect";
import type { GetQueryResultsCommandOutput } from "@aws-sdk/client-cloudwatch-logs";
import {
  AwsReply,
  AwsResult,
  type AwsQuery,
  type AwsSource,
} from "../../../shared/aws.ts";
import { clean } from "../agents/activity.ts";
import type { connect } from "./sdk.ts";

export type Connection = Awaited<ReturnType<typeof connect>>;

export const failure = AwsReply.cases.Error.make;

export function request<T>(
  action: string,
  call: (signal: AbortSignal) => Promise<T>,
) {
  return Effect.tryPromise({
    try: call,
    catch: (error) => {
      const code = error instanceof Error ? error.name : "";

      if (/AccessDenied|UnauthorizedOperation/.test(code))
        return failure({
          kind: "Permission",
          message:
            "AWS denied " +
            action +
            ". Check the selected role and permissions.",
        });

      if (
        /Credential|Token|Expired|InvalidClient|UnauthorizedSSO|Signature|SSO/.test(
          code,
        )
      )
        return failure({
          kind: "Credentials",
          message:
            "Check this profile’s credentials or renew its AWS SSO session.",
        });

      if (/ResourceNotFound/.test(code))
        return failure({
          kind: "Query",
          message: "Log group not found. Check the region and group name.",
        });

      return failure({
        kind: "Unavailable",
        message:
          "Could not complete " +
          action +
          ". Check the region, network and AWS configuration.",
      });
    },
  });
}

const errors = "filter @message like /(?i)(error|exception|fatal|timeout)/";

const queries = {
  Trend:
    errors +
    " | stats count(*) as hits by floor(toMillis(@timestamp) / 60000) as minute",
  Errors:
    errors + " | fields @timestamp, @message | sort @timestamp desc | limit 40",
  Recent: "fields @timestamp, @message | sort @timestamp desc | limit 40",
};

function normalize(
  source: AwsSource,
  query: AwsQuery,
  end: number,
  data: GetQueryResultsCommandOutput,
) {
  const buckets = Array<number>(
    query.mode === "Trend" ? query.minutes : 0,
  ).fill(0);

  const logs: AwsResult["logs"][number][] = [];

  for (const row of data.results ?? []) {
    const field = (key: string) => row.find((f) => f.field === key)?.value;

    if (query.mode === "Trend") {
      const index = Number(field("minute")) - end / 60 + query.minutes;
      const hits = Number(field("hits"));

      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= buckets.length ||
        !Number.isSafeInteger(hits) ||
        hits < 0
      )
        throw Error("Unexpected bucket");
      buckets[index] += hits;
    } else {
      const time = field("@timestamp"),
        message = field("@message");

      if (!time || message === undefined) throw Error("Unexpected log");
      logs.push({ time, message: clean(message).slice(0, 800) });
    }
  }

  return AwsResult.make({
    summary: {
      ...query,
      group: source.group,
      region: source.region,
      end,
      count: buckets.length ? buckets.reduce((a, b) => a + b, 0) : logs.length,
      scanned: data.statistics?.bytesScanned ?? 0,
      buckets,
    },
    logs,
  });
}

export const investigate = Effect.fn("CloudWatch.investigate")(function* (
  client: Connection,
  source: AwsSource,
  query: AwsQuery,
) {
  const end = Math.floor(Date.now() / 60000) * 60;

  const { queryId } = yield* request("logs:StartQuery", (s) =>
    client.start(
      source.group,
      queries[query.mode],
      end - query.minutes * 60,
      end - 1,
      s,
    ),
  );

  const invalid = failure({
    kind: "Query",
    message:
      "CloudWatch did not return a complete, usable result. Try a shorter window.",
  });

  if (!queryId) return yield* Effect.fail(invalid);

  let completed = false;

  const poll = Effect.gen(function* () {
    const data = yield* request("logs:GetQueryResults", (s) =>
      client.poll(queryId, s),
    );

    if (data.status === "Running" || data.status === "Scheduled") return null;

    if (data.status !== "Complete" || data.nextToken || !data.results)
      return yield* Effect.fail(invalid);
    completed = true;

    return yield* Effect.try({
      try: () => normalize(source, query, end, data),
      catch: () => invalid,
    });
  });

  const value = yield* poll.pipe(
    Effect.repeat({
      while: (result) => result === null,
      schedule: Schedule.spaced("1 second"),
    }),
    Effect.ensuring(
      Effect.suspend(() =>
        completed
          ? Effect.void
          : request("logs:StopQuery", () => client.stop(queryId)).pipe(
              Effect.ignore,
            ),
      ),
    ),
  );

  if (!value) return yield* Effect.fail(invalid);

  return value;
});
