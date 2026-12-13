import { Effect } from "effect";
import { Msg, set } from "../app/model.ts";
import { Native } from "../app/ports.ts";

export const nativeLayer = Native.toLayer(
  Effect.succeed(({ id, terminal }) =>
    Effect.tryPromise({
      try: async () => {
        const desktop = window.factoryCodeDesktop;

        if (!desktop) throw Error("This action requires the desktop app.");

        if (!id) return set("path", await desktop.pick());
        await desktop.open(id, terminal);

        return Msg.Close();
      },
      catch: (e) =>
        Msg.Error({ message: e instanceof Error ? e.message : String(e) }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
