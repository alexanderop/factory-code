import { realpathSync } from "node:fs";
import { Schema } from "effect";
import { scratchId, type State } from "../../shared/contracts.ts";
import type { ContextRequest, ContextResult } from "../../shared/context.ts";
import { FileRequest } from "../../shared/files.ts";
import { worktreeFiles } from "./files.ts";
import { github, githubRepo } from "./github.ts";
import { git } from "./workspace.ts";

const decodePulls = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      number: Schema.Int,
      title: Schema.String,
      state: Schema.String,
      merged_at: Schema.NullOr(Schema.String),
    }),
  ),
);

export function repository(cwd: string) {
  const origin = git(cwd, "remote").split("\n").includes("origin")
    ? git(cwd, "remote", "get-url", "origin").trim()
    : "";

  const repo = githubRepo(origin);

  if (!repo) throw Error("Choose a project with a GitHub origin.");

  return repo;
}

// A fresh thread starts from HEAD. Do not offer ignored files or local edits
// from the original checkout that the agent won't see in its new worktree.
function headPaths(cwd: string) {
  const files = new Map<string, string>();

  for (const entry of git(cwd, "ls-tree", "-rz", "--full-tree", "HEAD").split(
    "\0",
  )) {
    const match = /^100(?:644|755) blob ([a-f0-9]+)\t([^\0\r\n]+)$/.exec(entry);

    if (match) files.set(match[2], match[1]);
  }

  return files;
}

export async function lookupContext(
  state: Pick<State, "projects" | "runs">,
  query: ContextRequest,
  api = github,
): Promise<ContextResult> {
  if (query.project === scratchId && !query.thread)
    return { paths: [], pulls: [], text: "" };
  const project = state.projects.find((p) => p.id === query.project);
  const thread = state.runs.find((r) => r.id === query.thread);

  if (
    (!project && !(query.project === scratchId && thread?.folder)) ||
    (query.thread &&
      (!thread ||
        thread.project !== query.project ||
        thread.remote ||
        thread.cloud ||
        !thread.cwd))
  )
    throw Error("Choose a local project or thread.");

  if (thread?.folder || project?.folder) {
    if (query.source === "pulls") return { paths: [], pulls: [], text: "" };

    const files = worktreeFiles(
      thread?.cwd ?? project!.path,
      query.source === "read"
        ? FileRequest.cases.Read.make({ path: query.path })
        : FileRequest.cases.List.make({}),
      true,
    );

    return { paths: files.paths, pulls: [], text: files.file?.text ?? "" };
  }

  const cwd = realpathSync(thread?.cwd ?? project!.path);

  if (realpathSync(git(cwd, "rev-parse", "--show-toplevel").trim()) !== cwd)
    throw Error("Missing Git workspace.");

  if (query.source === "pulls") {
    const repo = repository(cwd);

    const pulls = decodePulls(
      await api(
        "repos/" +
          repo +
          "/pulls?state=all&sort=updated&direction=desc&per_page=50",
      ),
    );

    return {
      paths: [],
      text: "",
      pulls: pulls
        .filter((p) => p.number > 0)
        .slice(0, 50)
        .map((p) => ({
          number: p.number,
          title: p.title.slice(0, 220),
          repo,
          state: p.merged_at ? "merged" : p.state,
        })),
    };
  }

  if (thread) {
    const files = worktreeFiles(
      cwd,
      query.source === "read"
        ? FileRequest.cases.Read.make({ path: query.path })
        : FileRequest.cases.List.make({}),
    );

    return { paths: files.paths, pulls: [], text: files.file?.text ?? "" };
  }

  const paths = headPaths(cwd);

  if (query.source === "files")
    return { paths: Array.from(paths.keys()), pulls: [], text: "" };
  const sha = paths.get(query.path);

  if (!sha) throw Error("Choose a tracked file in this project.");

  if (Number(git(cwd, "cat-file", "-s", sha)) > 256 * 1024)
    throw Error("Preview text files up to 256 KiB.");
  const text = git(cwd, "cat-file", "blob", sha);

  if (/[\0\uFFFD]/.test(text)) throw Error("Preview UTF-8 text files only.");

  return { paths: [], pulls: [], text };
}
