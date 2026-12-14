import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { join, basename, resolve } from "node:path";
import { Predicate } from "effect";
import { explain } from "../domain/errors.ts";
import { actionsRepo, githubRepo } from "./github.ts";
import { readFactory, revision } from "./projects/factory.ts";
import type { Project, Run } from "../../shared/contracts.ts";

const sample = resolve(import.meta.dirname, "../../example");

export function git(cwd: string, ...args: string[]) {
  return gitWith(cwd, {}, ...args);
}

export function gitWith(
  cwd: string,
  env: NodeJS.ProcessEnv,
  ...args: string[]
) {
  return execFileSync(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "commit.gpgSign=false",
      ...args,
    ],
    {
      cwd,
      env: { ...process.env, ...env },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 20000,
      maxBuffer: 8_000_000,
    },
  );
}

export function initExample(home: string) {
  const folder = join(home, "todo-app");

  if (!existsSync(folder)) {
    cpSync(sample, folder, { recursive: true });
    git(folder, "init", "-b", "main");
    git(folder, "add", ".");
    git(
      folder,
      "-c",
      "user.name=Factory Code",
      "-c",
      "user.email=demo@localhost",
      "commit",
      "-m",
      "Start todo example",
    );
  }

  return folder;
}

export function resolvePath(input: string) {
  const path = input.trim().replace(/^~(?=\/)/, homedir());

  if (!path.startsWith("/")) throw Error("Enter an absolute project path.");

  return resolve(path);
}

export function inspect(
  id: string,
  dir: string,
  example = false,
  folder = false,
): Project {
  const path = realpathSync(dir);
  let branch = "";

  if (folder && !existsSync(join(path, ".git")))
    return {
      id,
      path,
      name: basename(path),
      branch: "",
      revision: "folder",
      folder: true,
      problem: "",
      example: false,
      factory: null,
    };

  if (existsSync(join(path, ".git"))) {
    if (realpathSync(git(path, "rev-parse", "--show-toplevel").trim()) !== path)
      throw Error("Choose the root of a Git repository.");

    try {
      branch = git(path, "rev-parse", "--abbrev-ref", "HEAD").trim();
    } catch {}
  }

  let factory = null,
    problem = "";

  try {
    factory = readFactory(path);
  } catch (e) {
    problem = explain(e);
  }

  const factoryProblem = problem;

  if (!branch) {
    if (!factory && !problem)
      throw Error("Choose a factory folder or a Git repository with a commit.");
    problem ||=
      "Preview only. Execution needs a Git repository with an initial commit.";
    branch = "Preview";
  }

  let origin = "";

  if (branch !== "Preview") {
    try {
      origin = git(path, "remote", "get-url", "origin");
    } catch {
      /* No origin. */
    }
  }

  const repo = githubRepo(origin);
  const cloud = factory && actionsRepo(path, origin, factory.dispatch);

  const local = {
    id,
    name: basename(path),
    path,
    example,
    branch,
    factory,
    problem,
    revision: revision(factory),
  };

  const project = repo ? { ...local, githubRepo: repo } : local;
  const configured = cloud ? { ...project, actionsRepo: cloud } : project;

  return factoryProblem && branch !== "Preview"
    ? { ...configured, factoryProblem }
    : configured;
}

export function checkout(
  home: string,
  project: Project,
  id: string,
  pinnedBase?: string,
) {
  const cwd = join(home, "worktrees", id),
    branch = "factory-code/" + id.replace(/^remote-/, "").slice(0, 8);

  mkdirSync(join(home, "worktrees"), { recursive: true });
  const base = pinnedBase ?? git(project.path, "rev-parse", "HEAD").trim();
  git(project.path, "worktree", "add", "-b", branch, cwd, base);

  return { cwd, branch, base };
}

export function changes(run: Run, unstaged = false) {
  if (run.folder) return "";
  const args = ["--no-ext-diff", "--no-textconv", "--no-color"];

  let patch = git(
    run.cwd,
    "diff",
    ...args,
    ...(unstaged ? ["--no-renames"] : [run.base]),
    "--",
  );

  for (const path of git(
    run.cwd,
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  )
    .split("\0")
    .filter(Boolean)
    .slice(0, 40)) {
    if (patch.length > 180000) break;

    try {
      git(run.cwd, "diff", ...args, "--no-index", "--", "/dev/null", path);
    } catch (e) {
      if (e instanceof Error && "stdout" in e && Predicate.isString(e.stdout))
        patch += e.stdout;
    }
  }

  return patch.length > 180000
    ? patch.slice(0, 180000) + "\n… diff truncated"
    : patch;
}
