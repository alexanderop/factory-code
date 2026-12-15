import { Mount } from "@effect/ui";
import { Effect, Schema as S, Stream } from "effect";
import {
  DesignRequest,
  DesignReply,
  DesignAction,
} from "../../../shared/design.ts";
import { Event } from "./state.ts";

export const request = Mount.makeStream(
  "DesignRequest",
  { args: { input: DesignRequest, attempt: S.Number } },
  (_node: HTMLElement, { input, attempt }) =>
    Stream.fromEffect(
      Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch("/api/design", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Factory-Code": "1",
            },
            body: JSON.stringify(input),
            // Send a submitted brief even when its surface closes immediately.
            // Only explicit Stop cancels work accepted by the workspace server.
            signal: DesignAction.isAnyOf([
              "Create",
              "Research",
              "Review",
              "Stop",
            ])(input.action)
              ? null
              : signal,
          });

          const data: unknown = await response.json();

          if (!response.ok)
            return Event.Loaded({
              attempt,
              reply: null,
              error: S.decodeUnknownSync(S.String)(data),
            });

          return Event.Loaded({
            attempt,
            reply: S.decodeUnknownSync(DesignReply)(data),
            error: "",
          });
        },
        catch: () =>
          Event.Loaded({
            attempt,
            reply: null,
            error:
              "Could not load the project design. Check your connection and retry.",
          }),
      }).pipe(Effect.catch((event) => Effect.succeed(event))),
    ),
);
