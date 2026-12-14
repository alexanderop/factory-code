import { Schema as S } from "effect";
import { archiveEntries, entryLimit } from "../../../shared/documentKinds.ts";

const path = S.String.check(S.isMaxLength(1024));

export const Item = S.Struct({
  path,
  size: S.Int,
  modified: S.Int,
  directory: S.Boolean,
  encrypted: S.Boolean,
});

export type Item = typeof Item.Type;

export const List = S.Struct({
  items: S.Array(Item).check(S.isMaxLength(archiveEntries)),
  skipped: S.Int,
});

export type Request =
  | { id: number; name: string; blob: Blob }
  | { id: number; path: string; password: string };

export const Reply = S.Union([
  S.Struct({ id: S.Int, ...List.fields }),
  S.Struct({
    id: S.Int,
    blob: S.instanceOf(Blob).check(S.makeFilter((b) => b.size <= entryLimit)),
    mime: S.String,
  }),
  S.Struct({ id: S.Int, error: S.String, locked: S.Boolean }),
]);

export type Reply = typeof Reply.Type;
