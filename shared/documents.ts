import { Schema as S } from "effect";

export * from "./documentKinds.ts";

export const WorkspaceDocument = S.Struct({
  id: S.String,
  path: S.String.check(S.isMaxLength(4096)),
  version: S.String,
});

export type WorkspaceDocument = typeof WorkspaceDocument.Type;
