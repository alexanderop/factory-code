import { Effect, Schema } from "effect";
import { Discovery } from "../../shared/models.ts";
import { DiscoverModels } from "../app/ports.ts";
import { Msg } from "../app/model.ts";

export const discoveryLayer = DiscoverModels.toLayer(
  Effect.succeed((request) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch("/api/model-catalog", {
          method: "POST",
          headers: {
            "X-Factory-Code": "1",
            "Content-Type": "application/json",
          },
          signal,
          body: JSON.stringify(request),
        });

        if (!response.ok) throw Error();
        const data: unknown = await response.json();

        return Msg.Discovered({
          ...(request.acp
            ? { acp: request.acp, project: request.project ?? "" }
            : undefined),
          environment: request.environment ?? "local",
          result: Schema.decodeUnknownSync(Discovery)(data),
          error: "",
        });
      },
      catch: () =>
        Msg.Discovered({
          ...(request.acp
            ? { acp: request.acp, project: request.project ?? "" }
            : undefined),
          environment: request.environment ?? "local",
          result: null,
          error:
            "Could not load CLI models. Check the server connection and retry.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
