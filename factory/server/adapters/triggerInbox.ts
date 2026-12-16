import { Effect, Schedule, Schema } from "effect";
import type { RunService } from "../features/runs/service.ts";

const decode = Schema.decodeUnknownSync(
  Schema.NullOr(
    Schema.Struct({
      delivery: Schema.String.check(Schema.isUUID()),
    }),
  ),
);

export function triggerInbox(
  origin: string,
  token: string,
  job: string,
  send = fetch,
) {
  const url = new URL(origin);

  if (
    url.origin !== origin ||
    url.protocol !== "https:" ||
    !/^[!-~]{32,512}$/.test(token) ||
    !job
  )
    throw Error(
      "Set a dedicated HTTPS inbox origin, a read token and an automation ID.",
    );

  // Pull from one configured host only. No externally supplied data reaches
  // a worker prompt, workspace API or command line.
  async function poll(daily: RunService["daily"], signal: AbortSignal) {
    const headers = new Headers({ Authorization: "Bearer " + token });

    const post = async (path: string) => {
      const response = await send(origin + path, {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });

      if (!response.ok) throw Error("Inbox returned HTTP " + response.status);

      return response;
    };

    const response = await post("/next");
    const next = decode(await response.json());

    if (!next || signal.aborted || !daily.deliver(job, next.delivery)) return;
    headers.set("X-Delivery", next.delivery);
    await post("/ack");
  }

  return (daily: RunService["daily"]) =>
    Effect.tryPromise((signal) => poll(daily, signal)).pipe(
      Effect.retry(
        Schedule.exponential("2 seconds").pipe(Schedule.upTo({ times: 2 })),
      ),
      Effect.catch(() =>
        Effect.logWarning(
          "Could not poll the trigger inbox. Check its URL, credentials and automation.",
        ),
      ),
      Effect.repeat(Schedule.spaced("30 seconds")),
    );
}
