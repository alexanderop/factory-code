import { Schema as S } from "effect";

const label = S.NonEmptyString.check(S.isMaxLength(120));
const detail = S.NonEmptyString.check(S.isMaxLength(600));

const evidence = {
  source: S.NonEmptyString.check(S.isMaxLength(400)),
  line: S.Int.check(S.isGreaterThan(0)),
};

export const Designer = S.Literals(["codex", "claude-code"]);

export type Designer = typeof Designer.Type;

export const groups = [
  "Color",
  "Type",
  "Space",
  "Radius",
  "Motion",
  "Other",
] as const;

const Token = S.Struct({
  ...evidence,
  name: label,
  value: detail,
  group: S.Literals(groups),
  usage: detail,
});

const Example = S.Struct({
  ...evidence,
  name: label,
  usage: detail,
  states: S.Array(label).check(S.isMaxLength(12)),
});

export const Research = S.Struct({
  summary: detail,
  showcase: S.optionalKey(S.String.check(S.isMaxLength(20000))),
  tokens: S.Array(Token).check(S.isMaxLength(100)),
  components: S.Array(Example).check(S.isMaxLength(40)),
  patterns: S.Array(Example).check(S.isMaxLength(30)),
});

export type Research = typeof Research.Type;

export const Starter = S.Literals([
  "Quiet light",
  "Compact dark",
  "Warm editorial",
]);

export const System = S.Struct({
  ...Research.fields,
  starter: S.optionalKey(Starter),
  tokens: S.Array(
    S.Struct({ ...Token.fields, resolved: S.String, verified: S.Boolean }),
  ),
  created: S.Number,
  provider: Designer,
  files: S.Array(S.Struct({ path: S.String, hash: S.String })),
});

export type System = typeof System.Type;

export function needsStyle(kit: System) {
  return (
    !kit.starter &&
    !kit.tokens.length &&
    !kit.components.length &&
    !kit.patterns.length
  );
}

const notes = S.String.check(S.isMaxLength(4000));

// Previously saved project prototypes remain available for viewing and source inspection.
export const Version = S.Struct({
  title: label,
  description: detail,
  html: S.NonEmptyString.check(S.isMaxLength(262144)),
  check: S.optionalKey(
    S.Struct({
      repaired: S.Boolean,
      issues: S.Array(S.String),
    }),
  ),
  originalBrief: S.optionalKey(notes),
  id: S.String,
  created: S.Number,
  brief: notes,
  series: S.String,
  option: S.optionalKey(S.Int.check(S.isGreaterThan(0))),
  revision: S.Int,
  favorite: S.Boolean,
  provider: S.String,
  system: S.Number,
});

export type Version = typeof Version.Type;

function optionName(index: number) {
  let letters = "";

  for (let i = index; i > 0; i = Math.floor((i - 1) / 26))
    letters = String.fromCharCode(65 + ((i - 1) % 26)) + letters;

  return "Option " + letters;
}

export function versionName(v: Version) {
  const title = v.option ? optionName(v.option) + " · " + v.title : v.title;

  return v.revision > 1 ? title + " · v" + v.revision : title;
}

export const DesignReview = S.Struct({
  checked: S.Number,
  provider: Designer,
  report: S.NonEmptyString.check(S.isMaxLength(3000)),
  proposal: S.NullOr(System),
});

export const Book = S.Struct({
  review: S.optionalKey(DesignReview),
  revision: S.Int,
  kit: S.NullOr(System),
  guidance: notes,
  versions: S.Array(Version),
});

export type Book = typeof Book.Type;

export const emptyBook: Book = {
  revision: 0,
  kit: null,
  guidance: "",
  versions: [],
};

export const researchActions = {
  Research: { provider: Designer },
  Review: { provider: Designer },
};

export const DesignAction = S.TaggedUnion({
  ...researchActions,
  Load: {},
  Apply: {},
  Dismiss: {},
  Stop: { id: S.String },
  Wait: { id: S.String },
  Guidance: { text: notes },
  Delete: { id: S.String },
});

export type DesignAction = typeof DesignAction.Type;

export const DesignRequest = S.Struct({
  project: S.String,
  revision: S.Int,
  action: DesignAction,
});

export const DesignReply = S.Struct({
  book: Book,
  changed: S.Array(S.String),
  pending: S.optionalKey(S.String),
});

export type DesignReply = typeof DesignReply.Type;
