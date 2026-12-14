import { Effect, Schedule } from "effect";

export async function waitForPreview(url: string, seconds: number) {
  const target = URL.parse(url);

  if (
    !target ||
    !seconds ||
    !["localhost", "[::1]", "127.0.0.1"].includes(target.hostname) ||
    !["http:", "https:"].includes(target.protocol) ||
    target.username ||
    target.password
  )
    return;
  await Effect.runPromise(
    Effect.tryPromise(async (signal) => {
      const response = await fetch(target, {
        method: "HEAD",
        redirect: "manual",
        signal,
      });

      if (response.status >= 500) throw Error("Starting");
    }).pipe(
      Effect.retry(Schedule.spaced("250 millis")),
      Effect.timeout(seconds * 1000),
      Effect.catch(() => Effect.void),
    ),
  );
}
