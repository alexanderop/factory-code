import { execFile } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema as S } from "effect";
import { parse } from "yaml";
import type { CloudRun, Dispatch } from "../src/contracts.ts";

const workflow = ".github/workflows/factory.yml";
const repoPattern = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/;
const format = S.Struct({
  on: S.Struct({ issues: S.Struct({ types: S.Array(S.String) }) }),
  jobs: S.Record(S.String, S.Struct({ if: S.optionalKey(S.String) })),
});
function acceptsGo(text: string, repo: string) {
  const def = S.decodeUnknownSync(format)(parse(text, { maxAliasCount: 20 }));
  return (
    def.on.issues.types.includes("labeled") &&
    Object.values(def.jobs).some((job) => {
      const cond = job.if ?? "";
      const owner = cond.match(
        /github\.repository_owner\s*==\s*['"]([^'"]+)['"]/,
      );
      return (
        /github\.event\.label\.name\s*==\s*['"]factory:go['"]/.test(cond) &&
        (!owner || owner[1].toLowerCase() === repo.split("/")[0].toLowerCase())
      );
    })
  );
}
const dispatchFormat = S.Struct({
  on: S.Struct({
    workflow_dispatch: S.Struct({
      inputs: S.Record(
        S.String,
        S.Struct({
          type: S.optionalKey(S.String),
          required: S.optionalKey(S.Boolean),
          default: S.optionalKey(S.Unknown),
        }),
      ),
    }),
  }),
});
function acceptsDispatch(text: string, config: Dispatch) {
  const { inputs } = S.decodeUnknownSync(dispatchFormat)(
    parse(text, { maxAliasCount: 20 }),
  ).on.workflow_dispatch;
  return (
    Object.hasOwn(inputs, config.input) &&
    (inputs[config.input].type ?? "string") === "string" &&
    Object.entries(inputs).every(
      ([name, input]) =>
        name === config.input || !input.required || input.default !== undefined,
    )
  );
}
function workflowPath(dispatch?: Dispatch) {
  return dispatch ? ".github/workflows/" + dispatch.workflow : workflow;
}
export function actionsRepo(root: string, origin: string, dispatch?: Dispatch) {
  const repo = origin
    .trim()
    .match(
      /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)(?:\.git)?\/?$/i,
    )?.[1];
  if (
    !repo ||
    !repoPattern.test(repo) ||
    repo.endsWith("/..") ||
    repo.endsWith("/.")
  )
    return;
  try {
    let path = root;
    for (const segment of workflowPath(dispatch).split("/")) {
      path = join(path, segment);
      const file = lstatSync(path);
      if (
        file.isSymbolicLink() ||
        file.size > 524288 ||
        (!file.isDirectory() && !file.isFile())
      )
        return;
    }
    const text = readFileSync(path, "utf8");
    if (dispatch ? acceptsDispatch(text, dispatch) : acceptsGo(text, repo))
      return repo;
  } catch {
    return;
  }
}

export type Api = (
  path: string,
  body?: Record<string, unknown>,
) => Promise<unknown>;
// Never pass a request, issue title or auth token as a command argument.
export const github: Api = (path, body) =>
  new Promise((resolve, reject) => {
    const args = [
      "api",
      "--hostname",
      "github.com",
      path,
      ...(path.endsWith("/dispatches")
        ? ["-H", "X-GitHub-Api-Version: 2026-03-10"]
        : []),
      ...(body ? ["--method", "POST", "--input", "-"] : []),
    ];
    const proc = execFile(
      "gh",
      args,
      {
        timeout: 20000,
        maxBuffer: 4_000_000,
        env: { ...process.env, GH_PROMPT_DISABLED: "1" },
      },
      (error, stdout, stderr) => {
        if (error) {
          const reason =
            error.code === "ENOENT"
              ? "Install GitHub CLI and sign in with gh auth login."
              : /401|auth login|not logged in/i.test(stderr)
                ? "Sign in with gh auth login and try again."
                : /403/.test(stderr)
                  ? "GitHub denied access. Check your account and permissions."
                  : /404/.test(stderr)
                    ? "GitHub could not find the repository, workflow, label or issue."
                    : "GitHub request failed. Check gh auth status and your network.";
          return reject(Error(reason));
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(Error("Unexpected GitHub response."));
        }
      },
    );
    proc.stdin?.on("error", () => {});
    proc.stdin?.end(body ? JSON.stringify(body) : undefined);
  });

const account = S.Struct({ login: S.String });
const repository = S.Struct({
  full_name: S.String,
  default_branch: S.String,
  visibility: S.String,
  has_issues: S.Boolean,
  archived: S.Boolean,
  permissions: S.Struct({ push: S.Boolean }),
});
const file = S.Struct({ content: S.String, sha: S.String });
const labels = S.Array(S.Struct({ name: S.String }));
const issueData = S.Struct({
  number: S.Number,
  title: S.String,
  body: S.NullOr(S.String),
  state: S.String,
  labels,
  pull_request: S.optionalKey(S.Unknown),
  updated_at: S.String,
});
const comments = S.Array(
  S.Struct({ id: S.Number, body: S.String, user: S.NullOr(account) }),
);
const runData = S.Struct({
  status: S.String,
  conclusion: S.NullOr(S.String),
  path: S.String,
  event: S.String,
});
export function issueNumber(prompt: string) {
  if (!/^#\d+$/.test(prompt)) return 0;
  const n = Number(prompt.slice(1));
  if (!Number.isSafeInteger(n) || n < 1)
    throw Error("Enter an issue number such as #123.");
  return n;
}
export async function inspectCloud(
  api: Api,
  repo: string,
  prompt: string,
  dispatch?: Dispatch,
) {
  if (!repoPattern.test(repo) || !prompt || prompt.length > 16000)
    throw Error(
      "Choose a GitHub project and enter a request up to 16,000 characters.",
    );
  const root = "repos/" + repo;
  const issue = dispatch ? 0 : issueNumber(prompt);
  const [user, metadata, definition, action, label] = await Promise.all([
    api("user"),
    api(root),
    api(root + "/contents/" + workflowPath(dispatch)),
    api(root + "/actions/workflows/" + (dispatch?.workflow ?? "factory.yml")),
    dispatch ? undefined : api(root + "/labels/factory:go"),
  ]);
  const { login } = S.decodeUnknownSync(account)(user);
  const info = S.decodeUnknownSync(repository)(metadata);
  if (dispatch) {
    if (
      info.archived ||
      !info.permissions.push ||
      info.full_name.toLowerCase() !== repo.toLowerCase()
    )
      throw Error("Check repository access and Actions permissions.");
    const def = S.decodeUnknownSync(file)(definition);
    if (
      S.decodeUnknownSync(S.Struct({ state: S.String }))(action).state !==
        "active" ||
      !acceptsDispatch(
        Buffer.from(def.content, "base64").toString("utf8"),
        dispatch,
      )
    )
      throw Error(
        "The published workflow must accept the configured task input.",
      );
    return {
      repo,
      login,
      branch: info.default_branch,
      visibility: info.visibility,
      sha: def.sha,
      issue: 0,
      title: prompt.split("\n")[0].slice(0, 120),
      body: prompt,
      previous: 0,
      version: "",
      dispatch,
    };
  }
  if (
    info.full_name.toLowerCase() !== repo.toLowerCase() ||
    login.toLowerCase() !== repo.split("/")[0].toLowerCase() ||
    !info.permissions.push
  )
    throw Error(
      "Sign in to GitHub CLI as the repository owner (" +
        repo.split("/")[0] +
        ") to start this factory.",
    );
  if (!info.has_issues || info.archived)
    throw Error("This repository cannot accept issues.");
  const def = S.decodeUnknownSync(file)(definition);
  if (
    S.decodeUnknownSync(S.Struct({ state: S.String }))(action).state !==
      "active" ||
    S.decodeUnknownSync(S.Struct({ name: S.String }))(label).name !==
      "factory:go" ||
    !acceptsGo(Buffer.from(def.content, "base64").toString("utf8"), repo)
  )
    throw Error(
      "The default branch needs an active Factory workflow triggered by factory:go.",
    );
  const base = {
    repo,
    branch: info.default_branch,
    visibility: info.visibility,
    login,
    issue,
    sha: def.sha,
  };
  if (!issue) {
    const first = prompt.split("\n")[0];
    const title = first.slice(0, 120).trim();
    return {
      ...base,
      title,
      body: first.length > 120 ? prompt : prompt.slice(first.length).trim(),
      previous: 0,
      version: "",
    };
  }
  const current = S.decodeUnknownSync(issueData)(
    await api(root + "/issues/" + issue),
  );
  if (
    current.number !== issue ||
    current.state !== "open" ||
    current.pull_request
  )
    throw Error("Choose an open issue, not a pull request.");
  if (
    current.labels.some((l) =>
      [
        "factory:go",
        "factory:running",
        "factory:review",
        "factory:rework",
      ].includes(l.name),
    )
  )
    throw Error(
      "This issue already has an active factory label or is awaiting review.",
    );
  const previous = (await statusComment(api, repo, issue))?.id ?? 0;
  return {
    ...base,
    title: current.title,
    body: current.body ?? "",
    previous,
    version: current.updated_at,
  };
}

export async function dispatchWorkflow(
  api: Api,
  repo: string,
  config: Dispatch,
  ref: string,
  prompt: string,
) {
  const result = await api(
    "repos/" + repo + "/actions/workflows/" + config.workflow + "/dispatches",
    { ref, inputs: { [config.input]: prompt } },
  );
  const { workflow_run_id: id } = S.decodeUnknownSync(
    S.Struct({ workflow_run_id: S.Number }),
  )(result);
  if (!Number.isSafeInteger(id) || id < 1)
    throw Error("Invalid workflow run ID.");
  return String(id);
}
export async function createIssue(
  api: Api,
  repo: string,
  title: string,
  body: string,
) {
  const result = await api("repos/" + repo + "/issues", { title, body });
  const { number } = S.decodeUnknownSync(S.Struct({ number: S.Number }))(
    result,
  );
  if (!Number.isSafeInteger(number) || number < 1)
    throw Error("Invalid GitHub issue number.");
  return number;
}
export async function applyGo(api: Api, repo: string, issue: number) {
  const applied = S.decodeUnknownSync(labels)(
    await api("repos/" + repo + "/issues/" + issue + "/labels", {
      labels: ["factory:go"],
    }),
  );
  if (!applied.some((l) => l.name === "factory:go"))
    throw Error("GitHub did not confirm the trigger label.");
}
async function statusComment(
  api: Api,
  repo: string,
  issue: number,
  after?: number,
) {
  const endpoint =
    "repos/" + repo + "/issues/" + issue + "/comments?per_page=100";
  let latest;
  for (let page = 1; page <= 10; page++) {
    const data = await api(endpoint + (page === 1 ? "" : "&page=" + page));
    const list = S.decodeUnknownSync(comments)(data);
    for (const comment of list) {
      if (
        comment.user?.login !== "github-actions[bot]" ||
        !comment.body.startsWith("<!-- factory-status -->")
      )
        continue;
      // Bind to the first report after submission, even if a later retry exists.
      if (after !== undefined && comment.id > after) return comment;
      latest = comment;
    }
    if (list.length < 100) return after === undefined ? latest : undefined;
  }
  throw Error(
    "Too many comments to identify this run. Check the issue on GitHub.",
  );
}
function linkNumber(body: string, prefix: string) {
  return body.split(prefix)[1]?.match(/^\d+\b/)?.[0] ?? "";
}
export async function cloudStatus(
  api: Api,
  cloud: CloudRun,
): Promise<CloudRun> {
  const { repo, issue } = cloud;
  const comment = cloud.dispatch
    ? undefined
    : await statusComment(api, repo, issue, cloud.previous);
  const root = "https://github.com/" + repo;
  const body = comment?.body ?? "";
  const linked = linkNumber(
    body,
    "[Open the run log](" + root + "/actions/runs/",
  );
  const runId = cloud.runId || linked;
  if (!runId) return cloud;
  const run = S.decodeUnknownSync(runData)(
    await api("repos/" + repo + "/actions/runs/" + runId),
  );
  if (
    run.path !== workflowPath(cloud.dispatch) ||
    run.event !== (cloud.dispatch ? "workflow_dispatch" : "issues")
  )
    throw Error("The run does not belong to this factory.");
  const report = linked === runId ? body : "";
  const summary =
    report
      .split("\n")
      .find((line) => line.startsWith("### "))
      ?.slice(4, 240)
      .replaceAll("`", "") || cloud.summary;
  const pr = linkNumber(report, root + "/pull/") || cloud.pr;
  const phase =
    run.status !== "completed"
      ? "Running"
      : run.conclusion === "cancelled"
        ? "Cancelled"
        : /❌ Stopped/.test(summary)
          ? "Blocked"
          : run.conclusion !== "success"
            ? "Failed"
            : pr
              ? "Ready for review"
              : "Completed";
  return {
    ...cloud,
    runId,
    summary: cloud.dispatch
      ? cloud.dispatch.workflow + " · " + (run.conclusion ?? run.status)
      : summary,
    pr,
    phase,
  };
}
