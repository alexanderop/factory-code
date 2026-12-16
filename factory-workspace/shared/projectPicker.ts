import { Schema as S } from "effect";

export const projectName = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

export const cloneSource =
  /^(?:(?:https:\/\/[\w.-]+(?::\d+)?\/|git@[\w.-]+:)[\w./-]+|\/[^\r\n\0]+)$/;

const path = S.String.check(S.isMaxLength(4096), S.isPattern(/^[^\0\r\n]*$/));

export const FolderQuery = S.Struct({ input: path, project: S.String });

export type FolderQuery = typeof FolderQuery.Type;

export const FolderListing = S.Struct({
  input: path,
  parent: S.String,
  target: S.String,
  missing: S.optionalKey(S.Boolean),
  entries: S.Array(S.Struct({ name: S.String, path: S.String })),
  more: S.Boolean,
  problem: S.String,
});

export type FolderListing = typeof FolderListing.Type;

export const ProjectIntent = S.TaggedUnion({
  Open: { path },
  Create: { name: path },
  Clone: { name: S.String.check(S.isMaxLength(80)), source: path },
});

export type ProjectIntent = typeof ProjectIntent.Type;

export function pathQuery(text: string) {
  return /^(?:\/|~(?:\/|$)|\.{1,2}(?:\/|$))/.test(text);
}

// Rank exact matches ahead of prefixes, substrings and subsequences.
export function matchRank(text: string, query: string) {
  const name = text.toLowerCase();
  const word = query.toLowerCase();

  if (!word || name === word) return 0;

  if (name.startsWith(word)) return 1;

  if (name.includes(word)) return 2;
  let start = 0;

  for (const char of word) {
    const index = name.indexOf(char, start);

    if (index < 0) return Infinity;
    start = index + char.length;
  }

  return 3;
}
