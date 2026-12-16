import { readdir, stat, lstat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import {
  matchRank,
  pathQuery,
  type FolderListing,
  type FolderQuery,
} from "../../../shared/projectPicker.ts";

const limit = 80;

export async function browseFolders(
  { input, project }: FolderQuery,
  projects: readonly { id: string; path: string }[],
  home = homedir(),
): Promise<FolderListing> {
  const current = projects.find((p) => p.id === project)?.path;
  const explicit = pathQuery(input);
  const search = ["~", ".", ".."].includes(input) ? input + "/" : input;
  const slash = search.lastIndexOf("/");
  const prefix = explicit ? search.slice(0, slash + 1) : "";
  const leaf = explicit ? search.slice(slash + 1) : input;
  const relative = /^\.{1,2}(?:\/|$)/.test(input);
  const base = relative ? current : home;
  const empty = { input, parent: "", target: "", entries: [], more: false };

  if (!base)
    return { ...empty, problem: "Select a project to use a relative path." };

  const expand = (value: string) =>
    resolve(
      base,
      value.replace(/^~(?=\/|$)/, () => home),
    );

  const short = (value: string) =>
    value === home
      ? "~"
      : value.startsWith(home + "/")
        ? "~" + value.slice(home.length)
        : value;

  const directory = expand(prefix);
  const target = explicit ? expand(input) : "";
  const parent = explicit && directory !== "/" ? short(dirname(directory)) : "";

  // A bare name also finds nearby repositories without indexing a user's disk.
  const roots = explicit
    ? [directory]
    : [
        ...new Set([
          ...(current ? [dirname(current)] : []),
          home,
          join(home, "Projects"),
          ...projects.map((p) => dirname(p.path)),
        ]),
      ].slice(0, 12);

  const groups = await Promise.all(
    roots.map(async (root) => {
      const children = await readdir(root, { withFileTypes: true }).catch(
        () => null,
      );

      if (!children) return null;

      const matches = children.flatMap((entry) => {
        if (
          (!entry.isDirectory() && !entry.isSymbolicLink()) ||
          (entry.name.startsWith(".") && !leaf.startsWith(".")) ||
          /[\r\n]/.test(entry.name)
        )
          return [];
        const rank = matchRank(entry.name, leaf);

        if (!Number.isFinite(rank)) return [];
        const path = join(root, entry.name);

        return [{ rank, name: entry.name, path, link: entry.isSymbolicLink() }];
      });

      return matches;
    }),
  );

  const sorted = groups
    .flatMap((group) => group ?? [])
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));

  const visible = await Promise.all(
    sorted.slice(0, limit + 1).map(async (item) => {
      if (
        item.link &&
        !(await stat(item.path).then(
          (s) => s.isDirectory(),
          () => false,
        ))
      )
        return null;

      return {
        name: item.name,
        path: explicit ? prefix + item.name : item.path,
      };
    }),
  );

  const entries = visible.filter((entry) => entry !== null);

  const missing =
    explicit &&
    !!leaf &&
    !!groups[0] &&
    (await lstat(target).then(
      () => false,
      (error: NodeJS.ErrnoException) => error.code === "ENOENT",
    ));

  return {
    input,
    parent,
    target,
    missing,
    entries: entries.slice(0, limit),
    more: sorted.length > limit,
    problem: groups.every((group) => group === null)
      ? "Folder unavailable. Check the path and read permissions."
      : "",
  };
}
