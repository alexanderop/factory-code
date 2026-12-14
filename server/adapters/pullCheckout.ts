import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import type { PullCheckout } from "../../shared/pulls.ts";
import type { GitHubApi } from "../ports.ts";
import { decodeDetail } from "./pullData.ts";
import { mergeFetched } from "./git.ts";
import { repository } from "./context.ts";
import { git } from "./workspace.ts";

function checkOrigin(cwd: string, p: PullCheckout) {
  if (
    realpathSync(git(cwd, "rev-parse", "--show-toplevel").trim()) !==
      realpathSync(cwd) ||
    repository(cwd) !== p.repo
  )
    throw Error("Project origin changed. Reload the pull request.");
}

async function current(cwd: string, p: PullCheckout, api: GitHubApi) {
  if (
    p.number < 1 ||
    !Number.isSafeInteger(p.number) ||
    !/^[a-f0-9]{40}$/.test(p.head)
  )
    throw Error("Choose a valid GitHub pull request.");
  checkOrigin(cwd, p);

  const remote = decodeDetail(
    await api("repos/" + p.repo + "/pulls/" + p.number),
  );

  if (remote.state !== "open" || remote.merged_at)
    throw Error("This pull request is no longer open.");

  if (
    remote.number !== p.number ||
    remote.head.sha !== p.head ||
    remote.head.ref !== p.branch ||
    remote.base.ref !== p.target ||
    (remote.head.repo?.full_name ?? "") !== p.sourceRepo
  )
    throw Error(
      "Pull request changed. Load new commits and review them before continuing.",
    );
  checkOrigin(cwd, p);

  return remote;
}

// Never import the fork's remote config, update the user's tracking branches,
// write FETCH_HEAD or switch the source checkout. Only keep the verified commit.
function fetchRef(cwd: string, number: number, ref: string) {
  return new Promise<void>((resolve, reject) => {
    execFile(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        "fetch",
        "--no-recurse-submodules",
        "--no-tags",
        "--no-prune",
        "--no-write-fetch-head",
        "--refmap=",
        "origin",
        "refs/pull/" + number + "/head:" + ref,
      ],
      {
        cwd,
        timeout: 60000,
        maxBuffer: 1_000_000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (error) => {
        if (error)
          reject(
            Error(
              "Could not fetch the pull request. Check Git access to origin and refresh the PR.",
            ),
          );
        else resolve();
      },
    );
  });
}

export async function preparePull(
  cwd: string,
  p: PullCheckout,
  api: GitHubApi,
) {
  const before = await current(cwd, p, api);

  if (before.base.sha !== p.base)
    throw Error("The base branch changed. Load new commits first.");
  const ref = "refs/factory-code/pulls/" + crypto.randomUUID();

  try {
    await fetchRef(cwd, p.number, ref);

    if (git(cwd, "rev-parse", "--verify", ref + "^{commit}").trim() !== p.head)
      throw Error(
        "Fetched a different PR revision. Load new commits and try again.",
      );
    const latest = await current(cwd, p, api);

    if (latest.base.sha !== p.base)
      throw Error("The base branch changed. Load new commits first.");

    return latest.title;
  } finally {
    git(cwd, "update-ref", "-d", ref);
  }
}

export async function syncPull(
  cwd: string,
  p: PullCheckout,
  api: GitHubApi,
  revision: string,
) {
  checkOrigin(cwd, p);

  const remote = decodeDetail(
    await api("repos/" + p.repo + "/pulls/" + p.number),
  );

  const latest = { ...p, head: remote.head.sha, base: remote.base.sha };
  await preparePull(cwd, latest, api);

  try {
    git(cwd, "merge-base", "--is-ancestor", p.head, latest.head);
    git(cwd, "merge-base", "--is-ancestor", "HEAD", latest.head);
  } catch {
    throw Error(
      "The PR and checkout have diverged. Inspect them before continuing.",
    );
  }

  return mergeFetched(cwd, revision, latest.head);
}

export async function checkPullPush(
  cwd: string,
  p: PullCheckout,
  sha: string,
  api: GitHubApi,
  fork?: string,
) {
  if (
    !p.sourceRepo ||
    (p.sourceRepo.toLowerCase() !== p.repo.toLowerCase()
      ? !fork || fork !== p.sourceRepo
      : !!fork || p.target === p.branch)
  )
    throw Error("Only a same-repository pull request branch can be updated.");
  await current(cwd, p, api);

  if (sha === p.head)
    throw Error("Commit your changes before updating the pull request.");

  try {
    git(cwd, "check-ref-format", "refs/heads/" + p.branch);
    git(cwd, "merge-base", "--is-ancestor", p.head, sha);
  } catch {
    throw Error(
      "The selected commit must extend the reviewed pull request revision.",
    );
  }
}
