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

export const System = S.Struct({
  ...Research.fields,
  tokens: S.Array(
    S.Struct({ ...Token.fields, resolved: S.String, verified: S.Boolean }),
  ),
  created: S.Number,
  provider: Designer,
  files: S.Array(S.Struct({ path: S.String, hash: S.String })),
});

export type System = typeof System.Type;

export const Concept = S.Struct({
  title: label,
  description: detail,
  html: S.NonEmptyString.check(S.isMaxLength(262144)),
});

export type Concept = typeof Concept.Type;

const notes = S.String.check(S.isMaxLength(4000));

export const Version = S.Struct({
  ...Concept.fields,
  id: S.String,
  created: S.Number,
  brief: notes,
  series: S.String,
  revision: S.Int,
  favorite: S.Boolean,
  provider: S.String,
  system: S.Number,
});

export type Version = typeof Version.Type;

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

export const DesignAction = S.TaggedUnion({
  Load: {},
  Review: { provider: Designer },
  Apply: {},
  Dismiss: {},
  Stop: {},
  Wait: {},
  Research: { provider: Designer },
  Guidance: { text: notes },
  Create: { provider: Designer, brief: notes, base: S.String, pair: S.Boolean },
  Save: { ...Concept.fields, base: S.String },
  Favorite: { id: S.String },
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
  pending: S.optionalKey(S.Literals(["Research", "Create", "Review"])),
});

export type DesignReply = typeof DesignReply.Type;
