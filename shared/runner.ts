import { Schema as S } from "effect";
import { SkillProvider } from "./skills.ts";
import { Attachment, optionalAttachments } from "./uploads.ts";
import { Approval, PermissionMode } from "./permissions.ts";
import { ReplyPreview } from "./streaming.ts";
import { Action, Provider, Run, Control, PairedOptions } from "./contracts.ts";

export const RunnerInput = S.Union([
  Action.cases.Start,
  Action.cases.ReplyQuestion,
  Action.cases.Steer,
  Action.cases.Queue,
  Action.cases.Goal,
  Action.cases.RestartSession,
  Action.cases.SetPermission,
  Action.cases.DecidePermission,
]);

export type RunnerInput = typeof RunnerInput.Type;

const livePermissions = {
  approvals: S.optionalKey(S.Array(Approval)),
  permissionModes: S.optionalKey(S.Array(PermissionMode)),
};

export const RunnerPulse = S.Struct({
  id: S.String,
  ...livePermissions,
  stamp: S.String,
  preview: S.NullOr(ReplyPreview),
  control: S.NullOr(Control),
});

export const RunnerSnapshot = S.Struct({
  ...Run.fields,
  ...livePermissions,
  preview: S.optionalKey(S.NullOr(ReplyPreview)),
  control: S.optionalKey(S.NullOr(Control)),
});

export const Transfer = S.Struct({
  project: S.String,
  id: S.String,
  name: S.String,
});

const start = {
  attachments: optionalAttachments,
  project: S.String,
  id: S.String,
  revision: S.String,
  head: S.String,
  provider: Provider,
  model: S.String,
  prompt: S.String,
  direct: S.Boolean,
};

export const RunnerRequest = S.TaggedUnion({
  Inspect: { project: S.String },
  Skills: { project: S.String, id: S.String, provider: SkillProvider },
  Input: {
    project: S.String,
    id: S.String,
    version: S.Number,
    action: RunnerInput,
  },
  Upload: { project: S.String, id: S.String, file: Attachment },
  Start: { ...start, options: S.optionalKey(PairedOptions) },
  // Distinct commands prevent legacy runners from ignoring permission settings.
  StartControlled: {
    ...start,
    options: PairedOptions,
    permission: PermissionMode,
  },
  Controlled: {
    project: S.String,
    id: S.String,
    version: S.Number,
    action: S.Union([RunnerInput, Action.cases.Answer]),
  },
  Status: { project: S.String, id: S.String, stamp: S.optionalKey(S.String) },
  Stop: { project: S.String, id: S.String, turn: S.optionalKey(S.Int) },
  Answer: {
    project: S.String,
    id: S.String,
    version: S.Number,
    approve: S.Boolean,
    note: S.String,
  },
});

export type RunnerRequest = typeof RunnerRequest.Type;
