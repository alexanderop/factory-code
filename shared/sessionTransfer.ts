import { Schema as S } from "effect";
import { sessionId } from "./activity.ts";

export const SessionArchive = S.Struct({
  provider: S.Literals(["codex", "claude-code"]),
  session: sessionId,
  model: S.String.check(S.isMaxLength(100)),
  title: S.String.check(S.isMaxLength(1024)),
  messages: S.Array(
    S.Struct({
      kind: S.Literals(["request", "result"]),
      text: S.String.check(S.isMaxLength(16 * 1024 * 1024)),
      time: S.Number,
    }),
  ).check(S.isMaxLength(50000)),
  data: S.String.check(S.isMaxLength(16 * 1024 * 1024)),
});

export type SessionArchive = typeof SessionArchive.Type;
