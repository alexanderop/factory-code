import {
  matchRank,
  pathQuery,
  type FolderListing,
} from "../../../shared/projectPicker.ts";
import type { Project } from "../../../shared/contracts.ts";
import type { Model } from "../../app/model.ts";

export const emptyResults = {
  pickerIndex: -1,
  completeFolder: false,
  projectFolders: null,
};

export const emptyPicker = { ...emptyResults, pickerTrail: [] };

export const folderPickers = [
  "Command palette",
  "New thread in",
  "Add project",
];

export function enterPicker(m: Model) {
  if (!folderPickers.includes(m.modal)) return emptyPicker;
  const { modal, query, path, pickerIndex } = m;

  return {
    ...emptyResults,
    pickerTrail: [...m.pickerTrail, { modal, query, path, pickerIndex }],
  };
}

export function matchingProjects(
  projects: readonly Pick<Project, "id" | "name" | "path" | "profile">[],
  current: string,
  search: string,
  pins: readonly string[] = [],
) {
  const pinned = new Set(pins);
  const words = search.trim().split(/\s+/);

  return projects
    .flatMap((project) => {
      if (project.profile?.archived) return [];

      const score = words.reduce(
        (sum, word) =>
          sum +
          Math.min(
            matchRank(project.name, word),
            project.path.toLowerCase().includes(word.toLowerCase())
              ? 4
              : Infinity,
          ),
        0,
      );

      return Number.isFinite(score) ? [{ project, score }] : [];
    })
    .sort(
      (a, b) =>
        a.score - b.score ||
        Number(b.project.id === current) - Number(a.project.id === current) ||
        Number(pinned.has(b.project.id)) - Number(pinned.has(a.project.id)),
    )
    .map(({ project }) => project);
}

export function repositoryName(source: string) {
  return (
    source
      .trim()
      .replace(/\/+$/, "")
      .split(/[/:]/)
      .at(-1)
      ?.replace(/\.git$/, "") ?? ""
  );
}

export function projectDestination(input: string) {
  const destination = input.trim().replace(/\/+$/, "");

  if (destination.startsWith("/") || destination.startsWith("~/")) {
    const slash = destination.lastIndexOf("/");

    return {
      name: destination.slice(slash + 1),
      parent: destination.slice(0, slash + 1),
    };
  }

  return { name: destination };
}

export function completion(listing: FolderListing) {
  const { input, entries, more } = listing;
  const first = entries[0];

  if (!first) return "";
  const leaf = input.slice(input.lastIndexOf("/") + 1).toLowerCase();

  const matches = entries.filter((entry) =>
    entry.name.toLowerCase().startsWith(leaf),
  );

  if (
    !more &&
    (entries.length === 1 ||
      matches.length === 1 ||
      first.name.toLowerCase() === leaf)
  )
    return first.path + "/";

  if (more || !pathQuery(input) || matches.length < 2) return "";

  let common = first.path;

  for (const match of matches.slice(1)) {
    while (common && !match.path.startsWith(common))
      common = common.slice(0, -1);
  }

  return common.length > input.length &&
    common.toLowerCase().startsWith(input.toLowerCase())
    ? common
    : "";
}

export const folderPath = (input: string) =>
  input === "/" ? "/" : input.replace(/\/+$/, "") + "/";
