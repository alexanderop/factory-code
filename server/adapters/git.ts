import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { GitRequest, type GitReview } from "../../shared/git.ts";
import type { Run } from "../../shared/contracts.ts";
import { githubRepo } from "./github.ts";
import { changes, git } from "./workspace.ts";

function safeRemote(value: string) {
  return !/[\r\n\0]/.test(value) &&
    (githubRepo(value) ||
      value.startsWith("/") ||
      /^(https:\/\/|git@)[a-zA-Z0-9.-]+[:/][a-zA-Z0-9_./-]+$/.test(value))
    ? value
    : "";
}

function origin(cwd: string, branch: string) {
  const names = git(cwd, "remote").split("\n").filter(Boolean);

  const none = {
    destination: "",
    source: "",
    repo: "",
    upstream: "",
    hasRemote: names.length > 0,
  };

  if (!names.includes("origin")) return none;

  const url = (...args: string[]) =>
    safeRemote(
      git(cwd, "remote", "get-url", ...args, "--all", "origin").replace(
        /\n$/,
        "",
      ),
    );

  const destination = url("--push");

  const upstream = git(
    cwd,
    "for-each-ref",
    "--format=%(upstream)",
    "refs/heads/" + branch,
  ).trim();

  const prefix = "refs/remotes/origin/";

  return {
    hasRemote: true,
    destination,
    source: url(),
    repo: githubRepo(destination) ?? "",
    upstream: upstream.startsWith(prefix) ? upstream.slice(prefix.length) : "",
  };
}

export function connectOrigin(cwd: string, destination: string) {
  if (!destination || !safeRemote(destination) || git(cwd, "remote").trim())
    throw Error(
      "Use an HTTPS or Git SSH address without credentials, or an absolute path, in a repository without remotes.",
    );
  git(cwd, "remote", "add", "origin", destination);
  const remote = origin(cwd, "");

  if (remote.source !== destination || remote.destination !== destination)
    throw Error(
      "Git rewrote the origin address. Check the new remote before pushing.",
    );
}

export async function fastForward(
  cwd: string,
  branch: string,
  revision: string,
) {
  if (!branch || branch.startsWith("-") || branch.length > 256)
    throw Error("Enter a remote branch.");
  const ref = "refs/heads/" + branch;

  try {
    git(cwd, "check-ref-format", ref);
  } catch {
    throw Error("Invalid remote branch.");
  }

  const state = status(cwd);

  if (!state.source || state.files.length || state.revision !== revision)
    throw Error("Review a clean worktree before pulling.");
  const tracking = "refs/remotes/origin/" + branch;
  await new Promise<void>((resolve, reject) =>
    execFile(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "fetch",
        "--no-tags",
        "--no-recurse-submodules",
        "--no-write-fetch-head",
        "--refmap=",
        "origin",
        ref + ":" + tracking,
      ],
      {
        cwd,
        timeout: 60000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (error) =>
        error
          ? reject(
              Error(
                "Fetch failed. Check the remote branch and authentication.",
              ),
            )
          : resolve(),
    ),
  );

  if (status(cwd).revision !== revision)
    throw Error("Git changed while fetching. Refresh before pulling.");
  const sha = git(cwd, "rev-parse", "--verify", tracking + "^{commit}").trim();

  return mergeFetched(cwd, revision, sha);
}

export function mergeFetched(cwd: string, revision: string, sha: string) {
  const before = status(cwd);

  if (before.files.length || before.revision !== revision)
    throw Error("Git changed while fetching. Review a clean checkout.");

  try {
    git(
      cwd,
      "-c",
      "merge.autoStash=false",
      "merge",
      "--ff-only",
      "--no-overwrite-ignore",
      "--no-edit",
      sha,
    );
  } catch {
    throw Error(
      "Cannot fast-forward safely. Check for diverging history or local files in the terminal.",
    );
  }

  return git(cwd, "rev-parse", "HEAD").trim();
}

export function push(cwd: string, sha: string, branch: string, fork?: string) {
  const destination = fork ? "https://github.com/" + fork + ".git" : "origin";

  if (
    fork &&
    (githubRepo(destination) !== fork ||
      git(cwd, "ls-remote", "--get-url", destination).trim() !== destination)
  )
    throw Error("Invalid or redirected fork destination.");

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
        destination,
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
  const branch = git(cwd, "branch", "--show-current").trim();
  const remote = origin(cwd, branch);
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

function localBranches(cwd: string) {
  return git(
    cwd,
    "for-each-ref",
    "--sort=-committerdate",
    "--format=%(refname:strip=2)%00%(objectname)%00%(if)%(worktreepath)%(then)yes%(end)",
    "refs/heads/",
  )
    .trimEnd()
    .split("\n")
    .filter(Boolean)
    .map((row) => {
      const [name, sha, taken] = row.split("\0");

      return { name, sha, occupied: taken === "yes" };
    });
}

function switchBranch(cwd: string, name: string, target: string | null) {
  if (
    !name ||
    name.length > 256 ||
    name.startsWith("-") ||
    name === "HEAD" ||
    name === "@"
  )
    throw Error("Enter a valid local branch name.");

  try {
    git(cwd, "check-ref-format", "refs/heads/" + name);
  } catch {
    throw Error("Enter a valid local branch name.");
  }

  const existing = localBranches(cwd).find((branch) => branch.name === name);

  if (target === null ? !!existing : !existing || existing.sha !== target)
    throw Error("Branch list changed. Refresh and choose again.");

  if (existing?.occupied)
    throw Error("This branch is already checked out in a worktree.");

  try {
    git(
      cwd,
      "switch",
      "--no-guess",
      "--no-overwrite-ignore",
      "--no-recurse-submodules",
      ...(target === null ? ["-c", name, "HEAD"] : ["--", name]),
    );
  } catch {
    throw Error(
      "Cannot switch safely. Check for local files, unfinished Git operations or another worktree.",
    );
  }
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

    if (GitRequest.guards.SwitchBranch(request)) {
      if (current.files.length)
        throw Error("Commit or stash local changes before switching branches.");
      switchBranch(cwd, request.name, request.target);
    } else if (GitRequest.guards.Commit(request)) {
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

  const result = {
    ...current,
    history: commits,
    staged: bounded(git(cwd, "diff", "--cached", ...safeDiff, "--")),
    comparison: GitRequest.guards.SwitchBranch(request)
      ? ""
      : bounded(git(cwd, "diff", ...safeDiff, run.base, "HEAD", "--")),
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

  return GitRequest.guards.Branches(request)
    ? { ...result, branches: localBranches(cwd) }
    : result;
}
