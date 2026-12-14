import { Effect, Schema as S } from "effect";
import {
  Appearance,
  defaults,
  type Theme,
} from "../features/appearance/state.ts";
import { suitable } from "../features/appearance/palette.ts";
import { apply } from "../features/appearance/runtime.ts";
import { Msg } from "../app/model.ts";
import { SaveAppearance } from "../app/ports.ts";

const key = "factory-code.appearance.v1";
const decode = S.decodeSync(S.fromJsonString(Appearance));
const query = "(prefers-color-scheme: dark)";
let settings = defaults;

function restore() {
  try {
    const parsed = decode(localStorage.getItem(key) ?? "");

    const valid = (t: Theme) =>
      suitable(t) && t.id.startsWith("custom-") && t.name.trim();

    return { ...parsed, custom: parsed.custom.filter(valid) };
  } catch {
    return defaults;
  }
}

export function appearanceModel() {
  settings = restore();
  const systemDark = window.matchMedia(query).matches;
  apply(settings, systemDark);

  return { appearance: settings, systemDark };
}

export function appearanceEvents(emit: (message: Msg) => void) {
  const media = window.matchMedia(query);

  const system = () => {
    apply(settings, media.matches);
    emit(Msg.SystemAppearance({ dark: media.matches }));
  };

  function storage(e: StorageEvent) {
    if (e.key !== key && e.key !== null) return;
    emit(Msg.AppearanceSync(appearanceModel()));
  }

  let serial = 0;

  function load(e: Event) {
    const el = e.target;

    if (!(el instanceof HTMLInputElement) || el.id !== "theme-file") return;
    const file = el.files?.[0];

    if (!file) return;
    el.value = "";
    const request = ++serial;

    const done = (source: string, error: string) => {
      if (request === serial && el.isConnected)
        emit(Msg.ImportTheme({ source, error }));
    };

    if (file.size > 1_000_000)
      return done("", "Choose a theme file under 1 MB.");
    void file.text().then(
      (text) => done(text, ""),
      () => done("", "Could not read the selected file."),
    );
  }

  media.addEventListener("change", system);
  window.addEventListener("storage", storage);
  window.addEventListener("change", load);

  return () => {
    serial++;
    media.removeEventListener("change", system);
    window.removeEventListener("storage", storage);
    window.removeEventListener("change", load);
  };
}

export const appearanceLayer = SaveAppearance.toLayer(
  Effect.succeed(({ appearance }) =>
    Effect.sync(() => {
      settings = appearance;
      apply(appearance, window.matchMedia(query).matches);

      try {
        localStorage.setItem(key, JSON.stringify(appearance));

        return Msg.AppearanceSaved({ error: "" });
      } catch {
        return Msg.AppearanceSaved({
          error:
            "Appearance will reset after reload. Browser storage is unavailable.",
        });
      }
    }),
  ),
);
