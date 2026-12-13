import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { join, basename, resolve } from "node:path";
import { Predicate } from "effect";
import { explain } from "../domain/errors.ts";
import { actionsRepo } from "./github.ts";
import { readFactory, revision } from "./projects/factory.ts";
import type { Project, Run } from "../../shared/contracts.ts";

const sample = resolve(import.meta.dirname, "../../example");

export function git(cwd: string, ...args: string[]) {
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

export function inspect(id: string, dir: string, example = false): Project {
  const path = realpathSync(dir);
  let branch = "";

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

  let cloud: string | undefined;

  if (
    factory &&
    branch !== "Preview" &&
    existsSync(
      join(
        path,
        ".github/workflows",
        factory.dispatch?.workflow ?? "factory.yml",
      ),
    )
  ) {
    try {
      cloud = actionsRepo(
        path,
        git(path, "remote", "get-url", "origin"),
        factory.dispatch,
      );
    } catch {
      /* No origin. */
    }
  }

  const project = {
    id,
    name: basename(path),
    path,
    example,
    branch,
    factory,
    problem,
    revision: revision(factory),
  };

  const configured = cloud ? { ...project, actionsRepo: cloud } : project;

  return factoryProblem && branch !== "Preview"
    ? { ...configured, factoryProblem }
    : configured;
}

export function checkout(home: string, project: Project, id: string) {
  const cwd = join(home, "worktrees", id),
    branch = "factory-code/" + id.replace(/^remote-/, "").slice(0, 8);

  mkdirSync(join(home, "worktrees"), { recursive: true });
  const base = git(project.path, "rev-parse", "HEAD").trim();
  git(project.path, "worktree", "add", "-b", branch, cwd, base);

  return { cwd, branch, base };
}

export function changes(run: Run) {
  const args = ["--no-ext-diff", "--no-textconv", "--no-color"];
  let patch = git(run.cwd, "diff", ...args, run.base, "--");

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
