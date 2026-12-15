import { Schema as S } from "effect";

export const options = {
  split: "Split diff",
  accessible: "Colorblind palette",
  hideSpace: "Hide whitespace changes",
  collapsed: "Collapse files by default",
  automatic: "Open changes on completion",
  internal: "Open pull requests in Factory Code",
} as const;

export const DiffPreferences = S.Struct({
  split: S.Boolean,
  wrap: S.optionalKey(S.Boolean),
  accessible: S.Boolean,
  hideSpace: S.Boolean,
  collapsed: S.Boolean,
  automatic: S.Boolean,
  internal: S.optionalKey(S.Boolean),
});

export const defaultDiffs = DiffPreferences.make({
  split: false,
  wrap: false,
  accessible: false,
  hideSpace: false,
  collapsed: false,
  automatic: false,
  internal: true,
});

export const DiffFolds = S.Struct({
  scope: S.String,
  files: S.Record(S.String, S.Boolean),
});

export const ReviewSelection = S.NullOr(
  S.Struct({
    kind: S.Literals(["file", "diff"]),
    path: S.String,
    location: S.String,
    start: S.optionalKey(S.Int),
    end: S.optionalKey(S.Int),
    removed: S.optionalKey(S.Boolean),
    source: S.String,
  }),
);

export const resetReview = {
  diffIndex: 0,
  diffHideMatch: false,
  diffQuery: "",
  diffFind: false,
  reviewSelection: null,
};
