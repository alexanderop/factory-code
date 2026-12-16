import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";
import { Attachments } from "./uploads.ts";
import { canCheckFolder } from "./relocation.ts";

export const RewindDraft = S.Struct({
  prompt: S.String,
  attachments: Attachments,
});

export const RewindPlan = S.Struct({
  ...RewindDraft.fields,
  token: S.String,
  id: S.String,
  index: S.Int,
  turns: S.Int,
  count: S.Int,
  paths: S.Array(S.String),
  problem: S.String,
});

export type RewindPlan = typeof RewindPlan.Type;

export function editableTurn(run: Run, index: number) {
  return (
    canCheckFolder(run) &&
    (!run.paired || !!run.paired.workspace) &&
    !run.missing &&
    (!run.id.startsWith("remote-") || !!run.paired?.workspace) &&
    index >= (run.sideChat?.start ?? 0) &&
    run.entries[index]?.kind === "request"
  );
}
