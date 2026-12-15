import { blocked } from "../../../shared/factoryRun.ts";
import { Schema as S } from "effect";
import type { Run, State } from "../../../shared/contracts.ts";

export const AlertSettings = S.Struct({
  mode: S.Literals(["off", "notifications", "sound", "both"]),
  inApp: S.Boolean,
});

export type AlertSettings = typeof AlertSettings.Type;

export const Notice = S.Struct({
  key: S.String,
  id: S.String,
  kind: S.Literals(["completed", "waiting", "question", "failed", "blocked"]),
});

export type Notice = typeof Notice.Type;

export const Alerts = S.Struct({
  settings: AlertSettings,
  notices: S.Array(Notice),
  error: S.String,
  saving: S.Boolean,
});

export const initialAlerts: typeof Alerts.Type = {
  settings: { mode: "off", inApp: false },
  notices: [],
  error: "",
  saving: false,
};

export const soundEnabled = ({ mode }: AlertSettings) =>
  mode === "sound" || mode === "both";

export const systemEnabled = ({ mode }: AlertSettings) =>
  mode === "notifications" || mode === "both";

export const noticeTitles = {
  completed: "Thread completed",
  blocked: "Factory blocked",
  waiting: "Approval needed",
  question: "Agent needs input",
  failed: "Thread failed",
};

// Provider approvals are transient. Keep their notification keys out of stored read receipts.
export function noticeRun(run: Run, data: Pick<State, "approvals">): Run {
  const request = data.approvals?.find((job) => job.id === run.id);

  if (!request) return run;

  return {
    ...run,
    attention: {
      key: request.key,
      kind: "waiting",
      revision: 0,
      quiet: false,
      read: false,
    },
  };
}

export function currentNotice(run: Run, key: string) {
  return (
    !run.archived &&
    run.attention?.key === key &&
    !run.attention.read &&
    !run.triage?.snooze
  );
}

// One event per turn, independent of how often the server refreshes a
// thread. A watch can start a second turn immediately after its first.
export function notificationGate() {
  const last = new Map<string, string>();
  const delayed = new Map<string, number>();

  function observe(runs: readonly Run[], now: number) {
    const ready: Notice[] = [];
    const remaining = new Set(last.keys());
    let next = Infinity;

    for (const run of runs) {
      const { id, attention } = run;
      const prior = last.get(id);
      const key = attention?.key ?? "";
      remaining.delete(id);
      last.set(id, key);
      const fresh = prior !== undefined && key !== prior;

      if (fresh) delayed.delete(id);

      if (
        !attention ||
        !currentNotice(run, key) ||
        attention.quiet ||
        attention.revision > 0 ||
        (attention.kind !== "completed" &&
          attention.kind !== "waiting" &&
          attention.kind !== "question" &&
          attention.kind !== "failed")
      ) {
        delayed.delete(id);
        continue;
      }

      if (!fresh && !delayed.has(id)) continue;

      if (
        fresh &&
        attention.kind === "completed" &&
        run.entries.findLast((e) => e.kind === "request")?.watchTurn
      )
        delayed.set(id, now + 5000);

      if (delayed.get(id) === 0) delayed.set(id, now + 5000);
      const due = delayed.get(id);

      if (due && now < due) {
        next = Math.min(next, due);
        continue;
      }

      delayed.delete(id);
      ready.push({ id, key, kind: blocked(run) ? "blocked" : attention.kind });
    }

    for (const id of remaining) {
      last.delete(id);
      delayed.delete(id);
    }

    return { ready, next };
  }

  return {
    observe,
    pause: () => {
      for (const id of delayed.keys()) delayed.set(id, 0);
    },
  };
}
