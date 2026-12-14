import { Schema as S } from "effect";
import type { Action, Entry, Run } from "../../../shared/contracts.ts";
import { GitRequest, Publication } from "../../../shared/git.ts";
import type { GitHubApi, ProjectFiles } from "../../ports.ts";
import { repoPattern } from "../cloud/workflow.ts";
import { entry } from "./events.ts";

const branchRef = S.Struct({ object: S.Struct({ sha: S.String }) });
const pull = S.Struct({ number: S.Int });

export async function publish(
  run: Run,
  action: Extract<Action, { _tag: "Publish" }>,
  files: Pick<
    ProjectFiles,
    "review" | "push" | "checkPullPush" | "fastForward" | "connectOrigin"
  > &
    Partial<Pick<ProjectFiles, "syncPull">>,
  github: GitHubApi,
): Promise<Entry> {
  if (
    run.archived ||
    run.remote ||
    run.cloud ||
    ["running", "waiting"].includes(run.status)
  )
    throw Error("Choose a finished local thread before publishing.");
  const state = files.review(run, GitRequest.cases.Status.make({}));
  const { branch, destination, repo } = state;
  const sha = state.history[0]?.sha;

  if (
    !branch ||
    !sha ||
    branch !== run.branch ||
    branch.startsWith("-") ||
    action.revision !== state.revision
  )
    throw Error(
      "Refresh Git status and confirm the current thread branch and destination.",
    );
  const { publication } = action;

  if (Publication.guards.Pull(publication)) {
    if (!state.source || state.files.length)
      throw Error("Commit or move local changes before pulling from origin.");

    const tip = await files.fastForward(
      run.cwd,
      publication.branch,
      state.revision,
    );

    return entry(
      "",
      "log",
      tip === sha
        ? "Already up to date with origin/" + publication.branch
        : "Pulled origin/" + publication.branch + " to " + tip.slice(0, 8),
    );
  }

  if (
    Publication.guards.CreateOrigin(publication) ||
    Publication.guards.ConnectOrigin(publication)
  ) {
    if (state.hasRemote) throw Error("This repository already has a remote.");
    let target: string;

    if (Publication.guards.CreateOrigin(publication)) {
      const { repo } = publication;

      if (
        !repoPattern.test(repo) ||
        /\/(\.|\.\.)$|\.git$/i.test(repo) ||
        repo.length > 140
      )
        throw Error("Enter a GitHub owner/repository name.");
      const [owner, name] = repo.split("/");

      const { login } = S.decodeUnknownSync(S.Struct({ login: S.String }))(
        await github("user"),
      );

      const path =
        login.toLowerCase() === owner.toLowerCase()
          ? "user/repos"
          : "orgs/" + owner + "/repos";

      const result = S.decodeUnknownSync(
        S.Struct({ full_name: S.String, private: S.Boolean }),
      )(await github(path, { name, private: publication.private }));

      if (
        result.full_name.toLowerCase() !== repo.toLowerCase() ||
        result.private !== publication.private ||
        files.review(run, GitRequest.cases.Status.make({})).revision !==
          state.revision
      )
        throw Error(
          "Repository created but publication details changed. Verify GitHub and connect the existing repository.",
        );
      target = "https://github.com/" + repo + ".git";
    } else target = publication.destination;
    files.connectOrigin(run.cwd, target);

    try {
      await files.push(run.cwd, sha, branch);
    } catch {
      throw Error(
        "Origin added. Push unconfirmed. Refresh Git status and check the remote before retrying Push branch.",
      );
    }

    return entry(
      "",
      "log",
      "Published " + sha.slice(0, 8) + " to " + target + " · " + branch,
    );
  }

  if (!destination)
    throw Error(
      "Review the current thread branch and destination before pushing.",
    );

  if (Publication.guards.SyncPull(publication)) {
    const linked = run.checkoutPull;

    if (
      !files.syncPull ||
      !linked ||
      !linked.sourceRepo ||
      linked.repo !== repo ||
      publication.expected !== linked.head ||
      state.files.length
    )
      throw Error("Refresh the PR and review a clean worktree before pulling.");
    const head = await files.syncPull(run.cwd, linked, github, state.revision);

    return {
      ...entry(
        "",
        "log",
        "Updated from " +
          linked.sourceRepo +
          " · " +
          linked.branch +
          " at " +
          head.slice(0, 8),
      ),
      pull: { repo, number: linked.number, head },
    };
  }

  if (Publication.guards.UpdatePull(publication)) {
    const pull = run.checkoutPull;

    if (
      !pull ||
      !repo ||
      pull.repo !== repo ||
      pull.head !== publication.expected
    )
      throw Error("Refresh the pull request and destination before pushing.");
    await files.checkPullPush(run.cwd, pull, sha, github, publication.fork);

    if (
      files.review(run, GitRequest.cases.Status.make({})).revision !==
      state.revision
    )
      throw Error(
        "Git changed while checking the PR. Review the current commit.",
      );
    await files.push(run.cwd, sha, pull.branch, publication.fork);

    return {
      ...entry(
        "",
        "log",
        "Pushed " + sha.slice(0, 8) + " to " + pull.branch + " for review.",
      ),
      pull: { repo, number: pull.number, head: sha },
    };
  }

  if (Publication.guards.Push(publication)) {
    await files.push(run.cwd, sha, branch);

    return entry(
      "",
      "log",
      "Pushed " + sha.slice(0, 8) + " to " + destination + " · " + branch,
    );
  }

  const { title, body, base, draft } = publication;

  if (
    !repo ||
    !title.trim() ||
    title.length > 256 ||
    body.length > 60000 ||
    !base.trim() ||
    base === branch ||
    base.length > 256
  )
    throw Error("Choose a GitHub repository, target branch and title.");
  const root = "repos/" + repo;

  const ref = S.decodeUnknownSync(branchRef)(
    await github(
      root +
        "/git/ref/heads/" +
        branch.split("/").map(encodeURIComponent).join("/"),
    ),
  );

  if (ref.object.sha !== sha)
    throw Error("Push the reviewed commit before opening a pull request.");

  const result = S.decodeUnknownSync(pull)(
    await github(root + "/pulls", {
      title: title.trim(),
      body,
      base,
      head: branch,
      draft,
    }),
  );

  return {
    ...entry(
      "",
      "log",
      "Opened pull request #" + result.number + " · " + title,
    ),
    pull: { repo, number: result.number },
  };
}
