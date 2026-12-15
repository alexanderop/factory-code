import { matchRank } from "../../../shared/projectPicker.ts";

const limit = 200;

export function folderOf(path: string) {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

function rank(path: string, query: string, literal: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);

  if (query !== literal) {
    if (path.toLowerCase() === literal) return -2;

    if (name.toLowerCase() === literal) return -1;
  }

  const byName = matchRank(name, query);
  const byPath = matchRank(path, query);

  // Exact paths and filename matches outrank hits in ancestor directories.
  if (!byPath) return 0;

  if (byName < 3) return byName + 1;

  if (byPath < 3) return 4;

  if (byName === 3) return 5;

  return byPath === 3 ? 6 : Infinity;
}

export function fileListing(
  paths: readonly string[],
  folder: string,
  filter: string,
  openPath = "",
) {
  const literal = filter
    .trim()
    .replace(/^@?\.?\//, "")
    .toLowerCase();

  const query = literal.replace(/\s+/g, "");

  if (query) {
    const matches = paths
      .flatMap((path) => {
        const score = rank(path, query, literal);

        return Number.isFinite(score) ? [{ path, score }] : [];
      })
      .sort((a, b) => a.score - b.score);

    return {
      query,
      rows: matches.slice(0, limit).map((item) => item.path),
      count: matches.length,
    };
  }

  const folders = new Set<string>();
  const files: string[] = [];

  for (const path of paths) {
    if (!path.startsWith(folder)) continue;
    const separator = path.indexOf("/", folder.length);

    if (separator === -1) files.push(path);
    else folders.add(path.slice(0, separator + 1));
  }

  const visible = files.slice(0, limit);

  // The file being revealed can be outside the initial directory page.
  if (openPath && files.length > limit && files.indexOf(openPath) >= limit)
    visible[limit - 1] = openPath;

  return {
    query,
    rows: [...folders, ...visible],
    count: folders.size + files.length,
  };
}

// Prefer a contiguous filename match before falling back to ordered characters.
export function matchOffsets(path: string, query: string) {
  const offsets = new Set<number>();

  if (!query) return offsets;
  const text = path.toLowerCase();
  const name = text.lastIndexOf("/") + 1;
  const filenameMatch = text.indexOf(query, name);
  let at = filenameMatch >= 0 ? filenameMatch : text.indexOf(query);

  if (at < 0)
    at = Number.isFinite(matchRank(text.slice(name), query)) ? name : 0;

  for (const char of query) {
    const index = text.indexOf(char, at);

    if (index === -1) break;
    at = index + char.length;

    for (let i = index; i < at; i++) offsets.add(i);
  }

  return offsets;
}
