import { Effect } from "effect";
import { download, preview } from "../features/browser/client.ts";
import { BrowserAction } from "../../shared/browser.ts";
import { PreviewRequest } from "../app/ports.ts";
import { Msg } from "../app/model.ts";

export const previewLayer = PreviewRequest.toLayer(
  Effect.succeed(({ id, action }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const { info, text, image } = await preview(id, action, signal);

        if (BrowserAction.guards.Capture(action) && image)
          download("data:image/png;base64," + image, "png");

        return Msg.PreviewDone({ id, action, info, text });
      },
      catch: (e) =>
        Msg.PreviewError({
          id,
          message: e instanceof Error ? e.message : String(e),
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
