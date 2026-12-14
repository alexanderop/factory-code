import { Schema as S } from "effect";
import type { Action, Entry, Run } from "../../../shared/contracts.ts";
import { GitRequest, Publication } from "../../../shared/git.ts";
import type { GitHubApi, ProjectFiles } from "../../ports.ts";
import { entry } from "./events.ts";

const branchRef = S.Struct({ object: S.Struct({ sha: S.String }) });
const pull = S.Struct({ number: S.Int });

export async function publish(
  run: Run,
  action: Extract<Action, { _tag: "Publish" }>,
  files: Pick<ProjectFiles, "review" | "push" | "checkPullPush">,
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
    !destination ||
    !sha ||
    branch !== run.branch ||
    !/^factory-code\/[a-f0-9]+$/.test(branch) ||
    action.revision !== state.revision
  )
    throw Error(
      "Refresh Git status and confirm the current thread branch and destination.",
    );
  const { publication } = action;

  if (Publication.guards.UpdatePull(publication)) {
    const pull = run.checkoutPull;

    if (
      !pull ||
      !repo ||
      pull.repo !== repo ||
      pull.head !== publication.expected
    )
      throw Error("Refresh the pull request and destination before pushing.");
    await files.checkPullPush(run.cwd, pull, sha, github);

    if (
      files.review(run, GitRequest.cases.Status.make({})).revision !==
      state.revision
    )
      throw Error(
        "Git changed while checking the PR. Review the current commit.",
      );
    await files.push(run.cwd, sha, pull.branch);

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
    await github(root + "/git/ref/heads/" + branch),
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
