import { Schema as S } from "effect";

import { RecoverySettings } from "./recovery.ts";
import { PermissionDefaults } from "./permissions.ts";

export const ThreadSettings = S.Struct({
  background: S.optionalKey(S.Boolean),
  recovery: S.optionalKey(RecoverySettings),
  permissions: S.optionalKey(PermissionDefaults),
  handoffDetails: S.optionalKey(S.Boolean),
  revision: S.Int,
  days: S.Int,
  keepPulls: S.Boolean,
  onMerge: S.Boolean,
  presets: S.Array(S.String),
});

export type ThreadSettings = typeof ThreadSettings.Type;

export const defaultThreads: ThreadSettings = {
  revision: 0,
  days: 7,
  keepPulls: false,
  onMerge: true,
  presets: ["1 hour", "3 hours", "9:00 AM tomorrow", "1 week"],
};

export const Triage = S.Struct({
  never: S.Boolean,
  resumed: S.Number,
  woke: S.Number,
  reason: S.Literals(["", "inactive", "merged", "closed"]),
  snooze: S.NullOr(
    S.Struct({
      until: S.NullOr(S.Int),
      after: S.Int,
      running: S.Boolean,
    }),
  ),
});

export type Triage = typeof Triage.Type;

export const awake: Triage = {
  never: false,
  resumed: 0,
  woke: 0,
  reason: "",
  snooze: null,
};

export const day = 86400000;

// Relative times are elapsed durations. Calendar times use the user's local
// clock, including across daylight saving transitions.
const units = new Map([
  ["m", 60000],
  ["h", 3600000],
  ["d", day],
  ["w", day * 7],
]);

export function presetTime(input: string, now: number) {
  const value = input.trim();

  const duration =
    /^(\d{1,5})\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w)$/i.exec(
      value,
    );

  if (duration) {
    const unit = duration[2].toLowerCase().charAt(0);

    const ms = Number(duration[1]) * (units.get(unit) ?? 0);

    return ms > 0 && ms <= 365 * day ? now + ms : undefined;
  }

  const clock = /^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s+tomorrow$/i.exec(value);

  if (!clock) return;
  const hour = Number(clock[1]);
  const period = clock[3]?.toLowerCase();

  if (period ? hour < 1 || hour > 12 : hour > 23) return;
  const target = new Date(now);
  target.setDate(target.getDate() + 1);
  target.setHours(
    period ? (hour % 12) + (period === "pm" ? 12 : 0) : hour,
    Number(clock[2] ?? 0),
    0,
    0,
  );

  return target.getTime();
}

export function settingsIssue(settings: ThreadSettings) {
  if (
    !Number.isInteger(settings.days) ||
    settings.days < 0 ||
    settings.days > 365
  )
    return "Choose a whole number of days from 0 to 365.";

  if (
    !settings.presets.length ||
    settings.presets.length > 8 ||
    settings.presets.some((s) => s.length > 48 || !presetTime(s, 0)) ||
    new Set(settings.presets.map((s) => s.toLowerCase())).size !==
      settings.presets.length
  )
    return "Enter 1 to 8 distinct options such as 3 hours or 9:00 PM tomorrow.";

  return "";
}
