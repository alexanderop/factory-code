import { AwsSummary, IncidentChart } from "./aws.ts";
import { ProjectIntent } from "./projectPicker.ts";
import { Preview } from "./streaming.ts";
import { InputContext, Meter } from "./usage.ts";
import { Schema as S } from "effect";

// One id per tool invocation, independent of provider ids that can repeat on
// the next turn. Later records supersede earlier ones without moving replies.
export const ToolActivity = S.Struct({
  id: S.String,
  kind: S.Literals(["command", "edit", "search", "tool"]),
  name: S.String,
  input: S.String,
  files: S.Array(S.String),
  status: S.Literals([
    "running",
    "completed",
    "failed",
    "declined",
    "interrupted",
  ]),
  exit: S.NullOr(S.Int),
  output: S.String,
  clipped: S.Boolean,
  started: S.Number,
  inspection: S.optionalKey(S.Boolean),
});

export type ToolActivity = typeof ToolActivity.Type;

export const Handoff = S.Struct({
  delivery: S.Literals(["messages", "text"]),
  budget: S.Int,
  bytes: S.Int,
  omitted: S.Int,
  clipped: S.Int,
  total: S.Int,
  details: S.Boolean,
  partial: S.Int,
  outcomes: S.Int,
});

export type Handoff = typeof Handoff.Type;

export const sessionId = S.String.check(
  S.isPattern(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i),
);

export const SessionState = S.Literals([
  "started",
  "resumed",
  "recovered",
  "forked",
]);

export type SessionState = typeof SessionState.Type;

export const WorkspaceOffer = S.TaggedUnion({
  Project: { intent: ProjectIntent },
  Group: { name: S.String.check(S.isMaxLength(64)) },
  Worktree: { task: S.String.check(S.isMaxLength(4000)) },
});

export const activityFields = {
  incident: S.optionalKey(IncidentChart),
  visualReport: S.optionalKey(S.String),
  investigation: S.optionalKey(AwsSummary),
  offer: S.optionalKey(WorkspaceOffer),
  session: S.optionalKey(SessionState),
  handoff: S.optionalKey(Handoff),
  tool: S.optionalKey(ToolActivity),
  interrupted: S.optionalKey(S.Boolean),
  intermediate: S.optionalKey(S.Boolean),
};

import { GoalProgress } from "./goals.ts";

const Detail = S.Struct({
  goal: S.optionalKey(GoalProgress),
  nativeId: S.optionalKey(sessionId),
  account: S.optionalKey(S.String),
  nativeTurn: S.optionalKey(S.String),
  ...activityFields,
  preview: S.optionalKey(Preview),
  context: S.optionalKey(InputContext),
  usage: S.optionalKey(Meter),
});

export type Detail = typeof Detail.Type;
