import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  scratchId,
  type Project,
  type Run,
  type Defaults,
} from "../../../shared/contracts.ts";
import { git, gitWith, inspect } from "../workspace.ts";

function isGitDirectory(dir: string, candidate: string) {
  // A .git directory may only contain tool settings. Git also understands
  // the .git files that point to a linked worktree's metadata.
  try {
    gitWith(dir, { LC_ALL: "C" }, "rev-parse", "--resolve-git-dir", candidate);

    return true;
  } catch (error) {
    // Keep unexpected Git failures from silently disabling the guard.
    if (
      error instanceof Error &&
      "stderr" in error &&
      String(error.stderr).startsWith("fatal: not a gitdir ")
    )
      return false;
    throw error;
  }
}

function checkRoot(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });

  if (stat && (!stat.isDirectory() || realpathSync(path) !== path))
    throw Error(
      "Scratch folders require a local directory without symbolic links.",
    );

  for (let dir = path; ; dir = dirname(dir)) {
    const dotGit = join(dir, ".git");

    if (
      (lstatSync(dotGit, { throwIfNoEntry: false }) &&
        isGitDirectory(dir, dotGit)) ||
      (lstatSync(join(dir, "HEAD"), { throwIfNoEntry: false }) &&
        lstatSync(join(dir, "objects"), { throwIfNoEntry: false }) &&
        isGitDirectory(dir, dir))
    )
      throw Error(
        "Scratch threads are unavailable inside a Git repository. Choose a Factory Code data directory outside Git.",
      );

    if (dirname(dir) === dir) return;
  }
}

export function scratchProject(home: string, defaults: Defaults): Project {
  const path = join(realpathSync(home), "scratch");
  let problem = "";

  try {
    checkRoot(path);
  } catch (e) {
    problem =
      e instanceof Error ? e.message : "Scratch folders are unavailable.";
  }

  if (defaults.enabled)
    problem ||=
      defaults.textProblem ||
      (defaults.text.trim()
        ? ""
        : "Global CLAUDE.md is empty. Check Global defaults.");

  return {
    id: scratchId,
    name: "No project",
    path,
    branch: "",
    folder: true,
    factory: null,
    example: false,
    problem,
    revision: defaults.revision,
    instructionSource: defaults.enabled ? "Global" : "",
  };
}

export function checkFolder(path: string) {
  if (realpathSync(path) !== path || !lstatSync(path).isDirectory())
    throw Error(
      "The workspace folder was moved or replaced. Restore it before continuing.",
    );
}

export function plainProject(home: string, dir: string) {
  const path = realpathSync(dir);
  checkFolder(path);
  const root = realpathSync(home);

  if (path === root || path === join(root, "scratch"))
    throw Error("Choose an individual folder outside the workspace data root.");
  checkRoot(path);

  return inspect(crypto.randomUUID(), path, false, true);
}

export function openFolder(project: Project, id: string, prompt: string) {
  if (project.id !== scratchId) {
    checkFolder(project.path);

    return project.path;
  }

  checkRoot(project.path);
  mkdirSync(project.path, { recursive: true, mode: 0o700 });
  const day = new Date().toISOString().slice(0, 10);

  const slug =
    prompt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 42)
      .replace(/^-|-$/g, "") || "thread";

  const path = join(project.path, day + "-" + slug + "-" + id.slice(0, 8));
  mkdirSync(path, { mode: 0o700 });

  return path;
}

export function promote(run: Run) {
  checkFolder(run.cwd);
  const project = inspect(crypto.randomUUID(), run.cwd, false, true);

  if (!project.folder && (!project.branch || project.branch === "Preview"))
    throw Error("Finish the first Git commit before promoting this folder.");

  return {
    project,
    base: project.folder ? "" : git(run.cwd, "rev-parse", "HEAD").trim(),
  };
}

export function initializeGit(p: Project) {
  const path = p.path;
  checkFolder(path);

  if (!lstatSync(join(path, ".git"), { throwIfNoEntry: false })) {
    checkRoot(path);
    git(path, "init", "-b", "main");
    // Only establish a base for diffs. The user chooses which files to stage.
    git(
      path,
      "-c",
      "user.name=Factory Code",
      "-c",
      "user.email=factory-code@localhost",
      "commit",
      "--allow-empty",
      "-m",
      "Initialize repository",
    );
  }

  const project = inspect(p.id, path);
  const base = git(path, "rev-parse", "--verify", "HEAD^{commit}").trim();

  return { project, base };
}

export function destinationFolder(home: string, dir: string, id: string) {
  const inspected = inspect(id, dir, false, true);
  checkFolder(inspected.path);

  if (inspected.folder)
    return { project: { ...plainProject(home, dir), id }, base: "" };

  if (!inspected.branch || inspected.branch === "Preview")
    throw Error("Choose a Git repository with an initial commit.");

  return {
    project: inspected,
    base: git(inspected.path, "rev-parse", "--verify", "HEAD^{commit}").trim(),
  };
}

export function available(run: Run) {
  try {
    if (run.inPlace) checkFolder(run.cwd);

    return (
      lstatSync(run.cwd).isDirectory() &&
      (run.folder ||
        !!lstatSync(join(run.cwd, ".git"), { throwIfNoEntry: false }))
    );
  } catch {
    return false;
  }
}
