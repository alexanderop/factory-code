import { InputContext } from "./usage.ts";
import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";

export const replyLimit = 60000;

export const Preview = S.Struct({
  text: S.String.check(S.isMaxLength(replyLimit)),
  commentary: S.Boolean,
});

export type Preview = typeof Preview.Type;

export const ReplyPreview = S.Struct({
  ...Preview.fields,
  context: S.optionalKey(InputContext),
  id: S.String,
  index: S.Int,
});

export type ReplyPreview = typeof ReplyPreview.Type;

// A new stage, retry or queued request invalidates earlier frames, even if
// the same thread is still running and uses the same worker.
export function currentPreview(
  run: Pick<Run, "id" | "status" | "entries"> | undefined,
  frame: ReplyPreview,
) {
  return (
    run?.id === frame.id &&
    run.status === "running" &&
    run.entries[frame.index]?.kind === "running" &&
    run.entries.findLastIndex((e) =>
      ["running", "result", "request", "error", "gate"].includes(e.kind),
    ) === frame.index
  );
}
