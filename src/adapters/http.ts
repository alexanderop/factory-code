import { Effect, Queue, Stream, Schema as S } from "effect";
import { Reply, State } from "../../shared/contracts.ts";
import { Msg } from "../app/model.ts";
import { Request } from "../app/ports.ts";

export const requestLayer = Request.toLayer(
  Effect.succeed(({ action }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const res = await fetch("/api/action", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Factory-Code": "1",
          },
          body: JSON.stringify(action),
          signal,
        });

        const data: unknown = await res.json();

        if (!res.ok) throw Error(String(data));
        const reply = S.decodeUnknownSync(Reply)(data);

        return Msg.Done({
          action,
          id: reply.id,
          defaults: reply.state.defaults,
          plan: reply.plan ?? null,
          remotePlan: reply.remotePlan ?? null,
        });
      },
      catch: (e) =>
        Msg.Error({ message: e instanceof Error ? e.message : String(e) }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export const snapshots = Stream.callback<Msg>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const stream = new EventSource("/api/events");
      stream.onmessage = (e) => {
        try {
          Queue.offerUnsafe(
            queue,
            Msg.Live({ state: S.decodeUnknownSync(State)(JSON.parse(e.data)) }),
          );
        } catch {
          Queue.offerUnsafe(
            queue,
            Msg.Error({ message: "Invalid workspace snapshot." }),
          );
        }
      };

      stream.onerror = () => Queue.offerUnsafe(queue, Msg.Lost());

      return () => stream.close();
    }),
    (release) => Effect.sync(release),
  ),
);
