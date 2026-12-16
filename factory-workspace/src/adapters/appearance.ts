import { Effect, Schema as S } from "effect";
import {
  Appearance,
  defaults,
  type Theme,
} from "../features/appearance/state.ts";
import { suitable } from "../features/appearance/palette.ts";

import { Msg } from "../app/model.ts";
import { SaveAppearance } from "../app/ports.ts";

const key = "factory-code.appearance.v1";
const decode = S.decodeSync(S.fromJsonString(Appearance));
const query = "(prefers-color-scheme: dark)";

function restore() {
  try {
    const parsed = decode(localStorage.getItem(key) ?? "");

    const valid = (t: Theme) =>
      suitable(t) && t.id.startsWith("custom-") && t.name.trim();

    return { ...parsed, custom: parsed.custom.filter(valid) };
  } catch {
    return document.querySelector('meta[name="factory-parent"]')
      ? { ...defaults, mode: "system" as const }
      : defaults;
  }
}

export function appearanceModel() {
  const settings = restore();
  const systemDark = window.matchMedia(query).matches;

  return { appearance: settings, systemDark };
}

export function appearanceEvents(emit: (message: Msg) => void) {
  const media = window.matchMedia(query);

  const system = () => {
    emit(Msg.SystemAppearance({ dark: media.matches }));
  };

  function storage(e: StorageEvent) {
    if (e.key !== key && e.key !== null) return;
    emit(Msg.AppearanceSync(appearanceModel()));
  }

  media.addEventListener("change", system);
  window.addEventListener("storage", storage);

  return () => {
    media.removeEventListener("change", system);
    window.removeEventListener("storage", storage);
  };
}

export const appearanceLayer = SaveAppearance.toLayer(
  Effect.succeed(({ appearance, finishEditor }) =>
    Effect.sync(() => {
      try {
        localStorage.setItem(key, JSON.stringify(appearance));

        return finishEditor
          ? Msg.ThemeSaved({ appearance })
          : Msg.AppearanceSaved({ error: "" });
      } catch {
        return Msg.AppearanceSaved({
          error: finishEditor
            ? "Could not save your theme. Free local storage and try again."
            : "Appearance will reset after reload. Browser storage is unavailable.",
        });
      }
    }),
  ),
);
