import { InspectServers } from "../../app/ports.ts";
import { Effect, Schema as S } from "effect";
import { ListeningServer } from "../../../shared/terminal.ts";
import { Msg } from "../../app/model.ts";

export const serverLayer = InspectServers.toLayer(
  Effect.succeed((request) =>
    Effect.tryPromise(async (signal) => {
      const response = await fetch("/api/servers", {
        method: "POST",
        headers: { "X-Factory-Code": "1", "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal,
      });

      const json: unknown = await response.json();

      if (!response.ok) throw Error(S.decodeUnknownSync(S.String)(json));

      return Msg.Listeners({
        id: request.id,
        slot: request.slot,
        items: S.decodeUnknownSync(S.Array(ListeningServer))(json),
        error: "",
      });
    }).pipe(
      Effect.catch((e) =>
        Effect.succeed(
          Msg.Listeners({
            id: request.id,
            slot: request.slot,
            items: [],
            error:
              e.cause instanceof Error
                ? e.cause.message
                : "Cannot list servers.",
          }),
        ),
      ),
    ),
  ),
);
