import { Effect, Schema as S } from "effect";
import {
  Report,
  Outbox,
  type Connected,
  type Pending,
} from "../../shared/connected.ts";
import { Msg } from "../app/model.ts";
import { ConnectCommand, SaveOutbox } from "../app/ports.ts";

export const outboxKey = "factory-code.outbox.v1";

function readQueue() {
  return S.decodeSync(S.fromJsonString(Outbox))(
    localStorage.getItem(outboxKey) ?? "[]",
  );
}

export function outbox() {
  try {
    return readQueue();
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
  Effect.succeed(({ item, operation }) =>
    Effect.tryPromise({
      // Serialize read-modify-write across desktop windows as well as browser tabs.
      try: (signal) =>
        navigator.locks.request(outboxKey, { signal }, async () => {
          const items = readQueue();

          const index = items.findIndex((row) =>
            item.id
              ? row.id === item.id
              : JSON.stringify(row) === JSON.stringify(item),
          );

          if (operation !== "stage" && index < 0)
            throw Error("The queue changed in another window.");

          if (operation === "send")
            await post(
              "outbox",
              items[index],
              AbortSignal.any([signal, AbortSignal.timeout(60000)]),
            );

          const next =
            operation === "stage"
              ? [...items, { ...item, id: crypto.randomUUID() }]
              : items.filter((_, i) => i !== index);

          S.decodeUnknownSync(Outbox)(next);
          localStorage.setItem(outboxKey, JSON.stringify(next));

          return Msg.OutboxSaved({ items: next, error: "" });
        }),
      catch: (e) =>
        Msg.OutboxSaved({
          items: outbox(),
          error:
            e instanceof Error ? e.message : "Check the queue before retrying.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
