import { Schema as S } from "effect";
import {
  IssueSnapshot,
  parseIssue,
  type IssueRequest,
} from "../../shared/issues.ts";
import { captureIssue } from "../features/runs/linkedIssues.ts";
import type { Store } from "../ports.ts";
import { githubRequest } from "./github.ts";

const user = S.Struct({ login: S.String });

const decodeIssue = S.decodeUnknownSync(
  S.Struct({
    html_url: S.String,
    title: S.String,
    state: S.String,
    body: S.NullOr(S.String),
    assignees: S.Array(user),
    comments: S.Int,
    pull_request: S.optionalKey(S.Unknown),
  }),
);

const decodeComments = S.decodeUnknownSync(
  S.Array(S.Struct({ user: S.NullOr(user), body: S.String })),
);

export async function readIssue(
  store: Pick<Store, "get" | "save" | "issueSnapshot">,
  request: IssueRequest,
  read = githubRequest,
) {
  const { id, url, refresh } = request;
  const run = store.get(id);
  const ref = parseIssue(url);
  const item = run.issueLinks?.items.find((i) => i.url === url);

  if (!ref || !item || run.remote || run.cloud)
    throw Error("Choose a linked issue.");

  if (!refresh) return store.issueSnapshot(id, url);

  if (ref.tracker !== "GitHub" || run.archived)
    throw Error("Choose a GitHub issue in an active thread.");

  const path = "repos/" + ref.scope + "/issues/" + ref.key.slice(1);
  const issue = decodeIssue(await read(path));

  if (issue.pull_request)
    throw Error("This is a pull request. Link it under Pull requests instead.");

  if (parseIssue(issue.html_url)?.url !== url)
    throw Error("GitHub returned a different issue.");

  const comments = issue.comments
    ? decodeComments(
        await read(
          path + "/comments?per_page=20&page=" + Math.ceil(issue.comments / 20),
        ),
      )
    : [];

  const snapshot = IssueSnapshot.make({
    title: issue.title.slice(0, 512),
    status: issue.state,
    assignee: issue.assignees
      .map((a) => a.login)
      .join(", ")
      .slice(0, 200),
    description: (issue.body ?? "").slice(0, 64000),
    comments: comments.map((c) => ({
      author: c.user?.login ?? "Deleted user",
      body: c.body.slice(0, 4000),
    })),
  });

  // A refresh may outlive an unlink, a newer snapshot or a turn.
  const current = store.get(id);
  const latest = current.issueLinks?.items.find((i) => i.url === url);

  if (!latest || current.archived || latest.captured !== item.captured)
    throw Error("The linked issue changed. Open it again.");
  store.save(captureIssue(current, ref, snapshot, "GitHub"), { url, snapshot });

  return snapshot;
}
