import { Effect } from "effect";
import { Msg, set } from "../app/model.ts";
import { Native, DesktopWindow } from "../app/ports.ts";

export const windowLayer = DesktopWindow.toLayer(
  Effect.succeed(({ kind, id }) =>
    Effect.tryPromise({
      try: async () => {
        if (!window.factoryCodeDesktop) throw Error("Desktop required.");
        await window.factoryCodeDesktop.window(kind, id);

        return Msg.Close();
      },
      catch: (e) =>
        Msg.Error({ message: e instanceof Error ? e.message : String(e) }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export const nativeLayer = Native.toLayer(
  Effect.succeed(({ id, terminal, editor }) =>
    Effect.tryPromise({
      try: async () => {
        const desktop = window.factoryCodeDesktop;

        if (!desktop) throw Error("This action requires the desktop app.");

        if (!id) return set("path", await desktop.pick());
        await desktop.open(id, terminal, editor);

        if (editor) {
          try {
            localStorage.setItem("factory-code.editor", editor);
          } catch {
            /* Session preference only. */
          }

          return Msg.Editors({
            items: await desktop.editors(),
            preferred: editor,
          });
        }

        return Msg.Close();
      },
      catch: (e) =>
        Msg.Error({ message: e instanceof Error ? e.message : String(e) }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
