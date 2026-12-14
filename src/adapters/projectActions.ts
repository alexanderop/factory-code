import { Effect, Schema as S } from "effect";
import { ProjectReply } from "../../shared/projectActions.ts";
import { Msg } from "../app/model.ts";
import { SubmitAction } from "../app/ports.ts";

export const projectLayer = SubmitAction.toLayer(
  Effect.succeed(({ request }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch("/api/project-actions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Factory-Code": "1",
          },
          signal,
          body: JSON.stringify(request),
        });

        const data: unknown = await response.json();

        if (!response.ok) throw Error(String(data));

        return Msg.ScriptResult({
          project: request.project,
          reply: S.decodeUnknownSync(ProjectReply)(data),
          error: "",
        });
      },
      catch: (error) =>
        Msg.ScriptResult({
          project: request.project,
          reply: null,
          error:
            error instanceof Error
              ? error.message
              : "Check the project before retrying.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
