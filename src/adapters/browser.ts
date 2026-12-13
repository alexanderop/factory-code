import { Subscription } from "@effect/ui";
import { Effect, Predicate, Schema as S } from "effect";
import { Msg, set, initial, type Model } from "../app/model.ts";
import { defaultKeys } from "../features/shortcuts/shortcuts.ts";
import { SaveKeys } from "../app/ports.ts";

const storage = "factory-code.shortcuts.v1";

const parseBindings = S.decodeSync(S.fromJsonString(S.JsonObject));

function bindings(): Record<string, string> {
  try {
    const saved = parseBindings(localStorage.getItem(storage) ?? "{}");

    return Object.fromEntries(
      Object.entries(defaultKeys).map(([id, key]) => [
        id,
        Predicate.isString(saved[id]) ? saved[id] : key,
      ]),
    );
  } catch {
    return defaultKeys;
  }
}

export function browserModel(): Model {
  return {
    ...initial,
    keys: bindings(),
    desktop: !!window.factoryCodeDesktop,
    mac:
      window.factoryCodeDesktop?.mac ??
      /Mac|iPhone|iPad/.test(navigator.platform),
  };
}

export const saveKeysLayer = SaveKeys.toLayer(
  Effect.succeed(({ keys }) =>
    Effect.try({
      try: () => {
        localStorage.setItem(storage, JSON.stringify(keys));

        return Msg.KeysSaved({ keys });
      },
      catch: () => Msg.KeysFailed(),
    }).pipe(Effect.catch((message) => Effect.succeed(message))),
  ),
);

const punctuation = new Map([
  ["Slash", "/"],
  ["Comma", ","],
  ["BracketLeft", "["],
  ["BracketRight", "]"],
  ["Period", "."],
  ["Backquote", "`"],
]);

export function chord(e: KeyboardEvent) {
  if (e.isComposing || e.defaultPrevented || (!e.metaKey && !e.ctrlKey))
    return "";

  const key = e.code.startsWith("Key")
    ? e.code.slice(3).toLowerCase()
    : e.code.startsWith("Digit")
      ? e.code.slice(5)
      : punctuation.get(e.code);

  return key
    ? ["mod", e.altKey && "alt", e.shiftKey && "shift", key]
        .filter(Boolean)
        .join("+")
    : "";
}

const isFrameMessage = S.is(
  S.Union([
    S.Struct({ type: S.Literal("factory-collapse") }),
    S.Struct({ type: S.Literal("factory-size"), height: S.Number }),
  ]),
);

// Keep the window listener attached during rebinding. Cancellation must happen
// inside the original keyboard event, using the latest workspace state.
export function browserEvents(state: Pick<Model, "keys" | "recording">) {
  return Subscription.direct<typeof state, Msg>(
    "browser",
    undefined,
    state,
    (_, controls) => {
      function key(e: KeyboardEvent) {
        controls.enter(({ keys, recording }) => {
          if (e.isComposing || e.defaultPrevented) return;

          if (e.key === "Escape") {
            controls.emit(Msg.Close());

            return;
          }

          const palette = document.querySelector(".palette");

          if (palette && ["ArrowUp", "ArrowDown", "Enter"].includes(e.key)) {
            const options = Array.from(palette.querySelectorAll("button"));

            const i = options.findIndex(
              (item) => item === document.activeElement,
            );

            if (e.key === "Enter" && i >= 0) return;

            if (!palette.contains(document.activeElement)) return;
            e.preventDefault();

            if (e.key === "Enter") options[0]?.click();
            else
              options[
                e.key === "ArrowDown"
                  ? (i + 1) % options.length
                  : i < 1
                    ? options.length - 1
                    : i - 1
              ]?.focus();

            return;
          }

          const key = chord(e);

          if (!key) return;

          if (
            !recording &&
            !Object.values(keys).includes(key) &&
            !/^mod\+[1-9]$/.test(key)
          )
            return;

          if (
            e.target instanceof HTMLElement &&
            e.target.closest("input,textarea,[contenteditable=true]") &&
            !recording &&
            [
              "mod+a",
              "mod+c",
              "mod+v",
              "mod+x",
              "mod+z",
              "mod+shift+z",
            ].includes(key)
          )
            return;
          e.preventDefault();

          if (!e.repeat) controls.emit(Msg.Key({ chord: key }));
        });
      }

      function frameEvent(e: MessageEvent<unknown>) {
        if (e.origin !== "null" || !isFrameMessage(e.data)) return;

        const frame = Array.from(
          document.querySelectorAll<HTMLIFrameElement>(".html-preview iframe"),
        ).find((f) => f.contentWindow === e.source);

        if (!frame) return;

        if (e.data.type === "factory-collapse" && frame.closest(".expanded"))
          controls.emit(set("expanded", ""));

        if (
          e.data.type === "factory-size" &&
          Number.isInteger(e.data.height) &&
          e.data.height > 0 &&
          !frame.closest(".expanded")
        )
          frame.height = String(Math.min(2000, Math.max(80, e.data.height)));
      }

      window.addEventListener("message", frameEvent);
      window.addEventListener("keydown", key);

      return () => {
        window.removeEventListener("keydown", key);
        window.removeEventListener("message", frameEvent);
      };
    },
  );
}
