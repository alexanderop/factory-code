import { Schema as S } from "effect";
import type { Run, Project } from "./contracts.ts";

export const MoveTarget = S.TaggedUnion({
  Project: { id: S.String, path: S.String, revision: S.String },
  Scratch: {},
  Folder: { path: S.String, shared: S.Boolean },
});

export function workspaceStamp(run: Run) {
  return JSON.stringify([
    run.id,
    run.project,
    run.cwd,
    run.workspaceVersion,
    run.updated,
    run.sidebarVersion,
    run.queue?.revision,
    run.watches?.map((w) => w.token),
    run.missing,
  ]);
}

export function movable(run: Run) {
  return (
    (!run.remote || !!run.paired?.workspace) &&
    !run.sideChat &&
    canCheckFolder(run)
  );
}

export function canCheckFolder(run: Run) {
  return (
    !run.archived &&
    !run.cloud &&
    !run.remote &&
    run.provider !== "example" &&
    run.status !== "running" &&
    run.status !== "waiting"
  );
}

export function sharedRoot(run: Run, project: Project | undefined) {
  return (
    !!project &&
    run.project === project.id &&
    run.cwd === project.path &&
    !run.remote &&
    !run.cloud
  );
}

export function destination(run: Run, p: Project) {
  return !p.example && !sharedRoot(run, p);
}
