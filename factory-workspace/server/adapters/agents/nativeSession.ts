import { Schema as S } from "effect";
import { importedRollout } from "../sessionTransfer.ts";
import { accountId } from "../accounts.ts";
import { sessionId } from "../../../shared/activity.ts";
import type { Run } from "../../../shared/contracts.ts";
import { workingGoal } from "../../../shared/goals.ts";
import type { Agent } from "../../ports.ts";

const validId = S.is(sessionId);

export class MissingSession extends Error {}

// Only the preceding request or the same interrupted turn can own a local session.
// A fork reuses the saved ID only to branch at the retained provider turn.
export function nativeSession(
  run: Run,
  enabled: boolean,
  report: Parameters<Agent>[4],
  recovered = false,
  compacting = false,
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

  if (!latest || latest.watchTurn || (latest.compactRequest && !compacting))
    return;
  const saved = run.nativeSession;

  const continuing =
    run.execution?.continuing &&
    run.execution.request === index &&
    saved?.request === index;

  const previous = continuing
    ? index
    : run.entries.slice(0, index).findLastIndex((e) => e.kind === "request");

  const since = run.entries.slice(previous + 1, index);

  let resume =
    !recovered &&
    saved &&
    validId(saved.id) &&
    (saved.account ?? "") === accountId() &&
    saved.owner === run.id &&
    saved.provider === run.provider &&
    saved.project === run.project &&
    saved.workspace === (run.workspaceVersion ?? "") &&
    saved.permission === (run.permission ?? "standard") &&
    saved.goalToken === (goal?.token ?? "") &&
    saved.request === previous &&
    previous >= 0 &&
    !since.some((e) => e.newSession || e.compaction) &&
    (goal ||
      saved.imported ||
      saved.interrupted ||
      since.some((e) => e.kind === "result" && e.session))
      ? saved.id
      : undefined;

  const imported =
    saved?.imported && run.provider === "codex" ? resume : undefined;

  const path = imported ? importedRollout(imported) : undefined;

  if (imported && !path) resume = undefined;
  const forkAt = resume ? saved?.forkAt : undefined;

  return {
    resume,
    forkAt,
    path,
    point(turn: string) {
      if (turn && turn.length <= 256 && !turn.startsWith("-"))
        report("", undefined, undefined, undefined, { nativeTurn: turn });
    },
    confirm(id: string) {
      if (
        !validId(id) ||
        (resume && (forkAt || path ? id === resume : id !== resume))
      )
        return false;
      report("", undefined, undefined, undefined, {
        nativeId: id,
        ...(accountId() ? { account: accountId() } : undefined),
        session:
          forkAt || path
            ? "forked"
            : resume
              ? "resumed"
              : recovered || imported
                ? "recovered"
                : "started",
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

const assistant = S.is(
  S.Struct({
    type: S.Literal("assistant"),
    uuid: sessionId,
    parent_tool_use_id: S.optionalKey(S.NullOr(S.String)),
  }),
);

const boundary = S.is(
  S.Struct({
    type: S.Literal("system"),
    subtype: S.Literal("compact_boundary"),
    session_id: sessionId,
  }),
);

export function claudeSession(session: NativeSession, compacting = false) {
  const id = session.resume ?? crypto.randomUUID();

  let compacted = false;

  let seen = false,
    absent = false,
    mismatch = false;

  return {
    args: session.forkAt
      ? [
          "--resume",
          id,
          "--fork-session",
          "--resume-session-at",
          session.forkAt,
        ]
      : [session.resume ? "--resume" : "--session-id", id],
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

      if (boundary(raw) && raw.session_id === id) compacted = true;
      seen = true;

      if (assistant(raw) && !raw.parent_tool_use_id) session.point(raw.uuid);

      if (init(raw)) mismatch = !session.confirm(raw.session_id);
    },
    failure() {
      if (absent && !seen)
        return new MissingSession("Claude session unavailable.");

      if (compacting && !compacted)
        return Error(
          "Claude did not confirm compaction. Check the CLI version or disable native compaction.",
        );

      if (mismatch)
        return Error(
          "Claude returned a different session. Check the workspace before retrying.",
        );
    },
  };
}
