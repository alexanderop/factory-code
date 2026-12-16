import { Effect, Schema as S } from "effect";
import { ActivitySettings, defaults } from "../features/activity/state.ts";
import { SaveActivity } from "../app/ports.ts";
import { Msg } from "../app/model.ts";

export const activityKey = "factory-code.activity.v1";
const decode = S.decodeSync(S.fromJsonString(ActivitySettings));

export function activitySettings() {
  try {
    const saved = localStorage.getItem(activityKey);

    return saved ? decode(saved) : defaults;
  } catch {
    return defaults;
  }
}

export const activityLayer = SaveActivity.toLayer(
  Effect.succeed(({ settings }) =>
    Effect.sync(() => {
      try {
        localStorage.setItem(activityKey, JSON.stringify(settings));

        return Msg.ActivitySaved({ settings, error: "" });
      } catch {
        return Msg.ActivitySaved({
          settings,
          error:
            "Activity preferences will reset on reload. Browser storage is unavailable.",
        });
      }
    }),
  ),
);
