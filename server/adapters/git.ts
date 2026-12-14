import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { GitRequest, type GitReview } from "../../shared/git.ts";
import type { Run } from "../../shared/contracts.ts";
import { githubRepo } from "./github.ts";
import { changes, git } from "./workspace.ts";

function origin(cwd: string) {
  const none = { destination: "", repo: "" };

  if (!git(cwd, "remote").split("\n").includes("origin")) return none;

  const destination = git(
    cwd,
    "remote",
    "get-url",
    "--push",
    "--all",
    "origin",
  ).trim();

  if (!destination || /[\r\n]/.test(destination)) return none;

  const repo = githubRepo(destination);

  if (repo) return { destination, repo };

  if (
    destination.startsWith("/") ||
    /^(https:\/\/|git@)[a-zA-Z0-9.-]+[:/][a-zA-Z0-9_./-]+$/.test(destination)
  )
    return { destination, repo: "" };

  return none;
}

export function push(cwd: string, sha: string, branch: string) {
  return new Promise<void>((resolve, reject) => {
    execFile(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "push.followTags=false",
        "push",
        "--no-force",
        "--recurse-submodules=no",
        "origin",
        sha + ":refs/heads/" + branch,
      ],
      {
        cwd,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        timeout: 60000,
        maxBuffer: 1_000_000,
      },
      (error) => {
        if (error)
          reject(
            Error(
              "Push could not be confirmed. Check origin, authentication and branch history before retrying.",
            ),
          );
        else resolve();
      },
    );
  });
}

function status(cwd: string) {
  const remote = origin(cwd);
  const branch = git(cwd, "branch", "--show-current").trim();
  const head = git(cwd, "rev-parse", "HEAD").trim();

  const report = git(
    cwd,
    "status",
    "--porcelain=v1",
    "-z",
    "--no-renames",
    "--untracked-files=all",
  );

  const files = report
    .split("\0")
    .filter(Boolean)
    .map((row) => ({
      path: row.slice(3),
      index: row[0] === "?" ? " " : row[0],
      worktree: row[1],
    }));

  const revision = createHash("sha256")
    .update(JSON.stringify(cwd))
    .update(JSON.stringify(remote))
    .update(branch)
    .update(head)
    .update(report)
    .update(git(cwd, "ls-files", "--stage", "-z"))
    .digest("hex");

  return { ...remote, branch, files, revision };
}

function history(cwd: string) {
  const fields = git(
    cwd,
    "log",
    "-100",
    "-z",
    "--format=%H%x00%s%x00%an%x00%as",
  ).split("\0");

  const commits = [];

  for (let i = 0; i + 3 < fields.length; i += 4)
    commits.push({
      sha: fields[i],
      subject: fields[i + 1],
      author: fields[i + 2],
      date: fields[i + 3],
    });

  return commits;
}

const safeDiff = [
  "--no-ext-diff",
  "--no-textconv",
  "--no-color",
  "--no-renames",
];

function bounded(patch: string) {
  return patch.length > 180000
    ? patch.slice(0, 180000) + "\n… diff truncated"
    : patch;
}

export function review(
  run: Run,
  request: GitRequest,
  readTurn?: (index: number) => string,
): GitReview {
  const { cwd } = run;

  if (
    realpathSync(git(cwd, "rev-parse", "--show-toplevel").trim()) !==
    realpathSync(cwd)
  )
    throw Error("The thread folder is no longer a worktree.");
  let current = status(cwd);

  if ("revision" in request) {
    if (current.branch !== run.branch || !current.branch)
      throw Error(
        "Switch back to the thread branch before changing Git state.",
      );

    if (current.revision !== request.revision)
      throw Error(
        "Git state changed. Refresh and review the staged files again.",
      );

    if (GitRequest.guards.Commit(request)) {
      const message = request.message.trim();

      if (!message || message.length > 4000)
        throw Error("Enter a commit message of up to 4,000 characters.");

      if (!current.files.some((f) => f.index !== " "))
        throw Error("Stage a file first.");
      git(cwd, "commit", "-m", message);
    } else {
      const stage = GitRequest.guards.Stage(request);
      const file = current.files.find((f) => f.path === request.path);

      if (!file || (stage ? file.worktree : file.index) === " ")
        throw Error("Choose a changed file.");
      const command = stage ? ["add"] : ["restore", "--staged"];
      git(cwd, "--literal-pathspecs", ...command, "--", file.path);
    }

    current = status(cwd);
  }

  const turn = GitRequest.guards.InspectTurn(request) ? request.index : null;
  const commits = history(cwd);
  const commit = GitRequest.guards.InspectCommit(request) ? request.sha : "";

  if (commit && !commits.some((c) => c.sha === commit))
    throw Error("Choose a recent commit.");

  return {
    destination: current.destination,
    repo: current.repo,
    branch: current.branch,
    revision: current.revision,
    files: current.files,
    history: commits,
    staged: bounded(git(cwd, "diff", "--cached", ...safeDiff, "--")),
    comparison: bounded(git(cwd, "diff", ...safeDiff, run.base, "HEAD", "--")),
    working: changes(run, true),
    commit,
    turn,
    patch:
      turn !== null && readTurn
        ? bounded(readTurn(turn))
        : commit
          ? bounded(git(cwd, "show", "--format=", ...safeDiff, commit, "--"))
          : "",
  };
}
