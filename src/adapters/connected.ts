import { Effect, Schema as S } from "effect";
import {
  Report,
  Outbox,
  type Connected,
  type Pending,
} from "../../shared/connected.ts";
import { Msg } from "../app/model.ts";
import { ConnectCommand, SaveOutbox } from "../app/ports.ts";

const key = "factory-code.outbox.v1";

export function outbox() {
  try {
    return S.decodeSync(S.fromJsonString(Outbox))(
      localStorage.getItem(key) ?? "[]",
    );
  } catch {
    return [];
  }
}

async function post(
  path: string,
  body: Connected | typeof Pending.Type,
  signal: AbortSignal,
) {
  const response = await fetch("/api/" + path, {
    method: "POST",
    headers: { "X-Factory-Code": "1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  const data: unknown = await response.json();

  if (!response.ok) throw Error(S.decodeUnknownSync(S.String)(data));

  return data;
}

export const connectedLayer = ConnectCommand.toLayer(
  Effect.succeed(({ request }) =>
    Effect.tryPromise({
      try: async (signal) =>
        Msg.Reported({
          rows: S.decodeUnknownSync(Report)(
            await post("connected", request, signal),
          ),
          error: "",
        }),
      catch: (e) =>
        Msg.Reported({
          rows: [],
          error: e instanceof Error ? e.message : "Request failed.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export const outboxLayer = SaveOutbox.toLayer(
  Effect.succeed(({ items, send }) =>
    Effect.tryPromise({
      try: async (signal) => {
        S.decodeUnknownSync(Outbox)(items);

        if (send >= 0) await post("outbox", items[send], signal);
        const next = items.filter((_, i) => i !== send);
        localStorage.setItem(key, JSON.stringify(next));

        return Msg.OutboxSaved({ items: next, error: "" });
      },
      catch: (e) =>
        Msg.OutboxSaved({
          items: outbox(),
          error:
            e instanceof Error ? e.message : "Check the queue before retrying.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
