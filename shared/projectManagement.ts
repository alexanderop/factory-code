import { Schema as S } from "effect";
import type { State } from "./contracts.ts";

export const ProjectProfile = S.Struct({
  alias: S.String.check(S.isMaxLength(100)),
  icon: S.Literals([
    "",
    "Folder",
    "CodeXml",
    "Globe",
    "Box",
    "Zap",
    "Star",
    "Workflow",
    "Terminal",
  ]),
  color: S.Literals(["", "Teal", "Purple", "Blue", "Orange", "Green"]),
  archived: S.Boolean,
});

export type ProjectProfile = typeof ProjectProfile.Type;

export const defaultProfile: ProjectProfile = {
  alias: "",
  icon: "",
  color: "",
  archived: false,
};

// Bind confirmation to the reviewed checkout and its contents across tabs.
export function projectImpact(state: State, id: string) {
  const project = state.projects.find((p) => p.id === id);
  const runs = state.runs.filter((r) => r.project === id);
  const jobs = state.daily?.jobs.filter((j) => j.project === id) ?? [];
  const archived = runs.filter((r) => r.archived).length;

  return {
    active: runs.some((r) => r.status === "running" || r.status === "waiting"),
    archived,
    threads: runs.length - archived,
    jobs: jobs.length,
    expected: JSON.stringify([
      project?.path,
      project?.name,
      project?.revision,
      runs.map((r) => JSON.stringify([r.id, r.cwd, !!r.archived])).sort(),
      jobs.map((j) => j.id).sort(),
    ]),
  };
}
