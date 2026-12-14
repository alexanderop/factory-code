import { execFile } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Schema } from "effect";
import type { GitHubApi } from "../ports.ts";
import type { Dispatch } from "../../shared/contracts.ts";
import {
  repoPattern,
  acceptsGo,
  acceptsDispatch,
  workflowPath,
} from "../features/cloud/workflow.ts";

export function githubRepo(origin: string) {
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

  return repo;
}

export function actionsRepo(root: string, origin: string, dispatch?: Dispatch) {
  const repo = githubRepo(origin);

  if (!repo) return;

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

// Never pass a request, issue title or auth token as a command argument.
export const github: GitHubApi = (path, body) => githubRequest(path, body);

export const githubRequest = (
  path: string,
  body?: Schema.Json,
  method: "POST" | "PUT" = "POST",
): Promise<Schema.Json> =>
  new Promise((resolve, reject) => {
    const args = [
      "api",
      "--hostname",
      "github.com",
      path,
      ...(path.endsWith("/dispatches")
        ? ["-H", "X-GitHub-Api-Version: 2026-03-10"]
        : []),
      ...(body ? ["--method", method, "--input", "-"] : []),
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
