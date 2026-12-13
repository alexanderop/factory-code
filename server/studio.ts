import { randomUUID } from "node:crypto";
import { renameSync, statSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readFactory, revision } from "./factory.ts";
import type { Action, Project } from "../src/contracts.ts";

// Resolve the destination from the registered project, never a browser-supplied path.
export function editFactory(
  project: Pick<Project, "path" | "factory">,
  draft: Extract<Action, { _tag: "FactoryEdit" }>,
) {
  const current = readFactory(project.path);
  if (
    !current ||
    !project.factory ||
    current.path !== project.factory.path ||
    revision(current) !== draft.revision
  )
    throw Error(
      "The factory changed on disk. Copy your edits, then reset the draft to load the latest version.",
    );
  if (Buffer.byteLength(draft.source) > 262144)
    throw Error("Keep factory.yaml under 256 KiB.");
  const candidate = readFactory(project.path, draft.source);
  if (!candidate) throw Error("Missing factory.yaml.");
  if (candidate.warning) throw Error(candidate.warning);
  if (!draft.save) return;
  const path = join(project.path, current.path);
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, draft.source, {
      flag: "wx",
      mode: statSync(path).mode & 0o777,
    });
    if (revision(readFactory(project.path)) !== draft.revision)
      throw Error("File changed before save. Reload the draft.");
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
