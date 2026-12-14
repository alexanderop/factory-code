import { Schema as S } from "effect";
import { sessionId } from "../../../shared/activity.ts";
import type { Run } from "../../../shared/contracts.ts";
import { workingGoal } from "../../../shared/goals.ts";
import type { Agent } from "../../ports.ts";

const validId = S.is(sessionId);

export class MissingSession extends Error {}

// Only use a local provider identifier for the immediately preceding request.
// An intervening portable turn, compaction, workspace move or fork breaks this chain.
export function nativeSession(
  run: Run,
  enabled: boolean,
  report: Parameters<Agent>[4],
  recovered = false,
) {
  const goal = workingGoal(run);

  if (
    (!enabled && goal?.provider !== "codex") ||
    run.design ||
    run.remote ||
    run.cloud ||
    (run.provider !== "codex" && run.provider !== "claude-code")
  )
    return;
  const index = run.entries.findLastIndex((e) => e.kind === "request");
  const latest = run.entries[index];

  if (!latest || latest.watchTurn || latest.compactRequest) return;
  const saved = run.nativeSession;

  const previous = run.entries
    .slice(0, index)
    .findLastIndex((e) => e.kind === "request");

  const since = run.entries.slice(previous + 1, index);

  const resume =
    !recovered &&
    saved &&
    validId(saved.id) &&
    saved.owner === run.id &&
    saved.provider === run.provider &&
    saved.project === run.project &&
    saved.workspace === (run.workspaceVersion ?? "") &&
    saved.permission === (run.permission ?? "standard") &&
    saved.goalToken === (goal?.token ?? "") &&
    saved.request === previous &&
    previous >= 0 &&
    !since.some((e) => e.newSession || e.compaction) &&
    (goal || since.some((e) => e.kind === "result" && e.session))
      ? saved.id
      : undefined;

  return {
    resume,
    confirm(id: string) {
      if (!validId(id) || (resume && id !== resume)) return false;
      report("", undefined, undefined, undefined, {
        nativeId: id,
        session: resume ? "resumed" : recovered ? "recovered" : "started",
      });

      return true;
    },
  };
}

export type NativeSession = NonNullable<ReturnType<typeof nativeSession>>;

const init = S.is(
  S.Struct({
    type: S.Literal("system"),
    subtype: S.Literal("init"),
    session_id: sessionId,
  }),
);

const missing = S.is(
  S.Struct({
    type: S.Literal("result"),
    subtype: S.Literal("error_during_execution"),
    session_id: sessionId,
    errors: S.Array(S.String),
    usage: S.Struct({
      input_tokens: S.Literal(0),
      output_tokens: S.Literal(0),
    }),
  }),
);

export function claudeSession(session: NativeSession) {
  const id = session.resume ?? crypto.randomUUID();

  let seen = false,
    absent = false,
    mismatch = false;

  return {
    args: [session.resume ? "--resume" : "--session-id", id],
    observe(raw: S.Json) {
      if (
        !seen &&
        session.resume &&
        missing(raw) &&
        raw.session_id === id &&
        raw.errors.length === 1 &&
        raw.errors[0] === "No conversation found with session ID: " + id
      ) {
        absent = true;

        return;
      }

      seen = true;

      if (init(raw)) mismatch = !session.confirm(raw.session_id);
    },
    failure() {
      if (absent && !seen)
        return new MissingSession("Claude session unavailable.");

      if (mismatch)
        return Error(
          "Claude returned a different session. Check the workspace before retrying.",
        );
    },
  };
}
