import { Schema as S } from "effect";
import { IssueSnapshot } from "../../../shared/issues.ts";

export const IssueResult = S.Struct({
  id: S.String,
  url: S.String,
  revision: S.Number,
  attempt: S.Number,
  snapshot: S.NullOr(IssueSnapshot),
  error: S.String,
});

export const IssuePanel = S.Struct({
  open: S.Boolean,
  pinned: S.Boolean,
  url: S.String,
  comments: S.Boolean,
  attempt: S.Number,
  result: S.NullOr(IssueResult),
});

export const closedIssue: typeof IssuePanel.Type = {
  open: false,
  pinned: false,
  url: "",
  comments: false,
  attempt: 0,
  result: null,
};
