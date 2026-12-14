import { Schema as S } from "effect";

export const FileRequest = S.TaggedUnion({
  List: {},
  Read: { path: S.String },
  Save: { path: S.String, revision: S.String, text: S.String },
});

export type FileRequest = typeof FileRequest.Type;

export const TextFile = S.Struct({
  path: S.String,
  revision: S.String,
  text: S.String,
});

export type TextFile = typeof TextFile.Type;

export const FileResult = S.Struct({
  paths: S.Array(S.String),
  file: S.NullOr(TextFile),
});

export type FileResult = typeof FileResult.Type;
