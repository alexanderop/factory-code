import { harnessInstructions } from "./harness.ts";
import { actionsRepo } from "./github.ts";
import { attachments } from "./attachments.ts";
import { providerOutput } from "./provider-output.ts";
import { execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  accessSync,
  constants,
} from "node:fs";
import { join, basename, resolve, delimiter } from "node:path";
import { readFactory, revision } from "./factory.ts";
import type {
  HtmlCard,
  Proposal,
  Project,
  Run,
  Stage,
  Worker,
} from "../src/contracts.ts";

const sample = resolve(import.meta.dirname, "../example");
export const explain = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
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
  return {
    ...(cloud ? { actionsRepo: cloud } : {}),
    ...(factoryProblem && branch !== "Preview" ? { factoryProblem } : {}),
    id,
    name: basename(path),
    path,
    example,
    branch,
    factory,
    problem,
    revision: revision(factory),
  };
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
      if (e instanceof Error && "stdout" in e && typeof e.stdout === "string")
        patch += e.stdout;
    }
  }
  return patch.length > 180000
    ? patch.slice(0, 180000) + "\n… diff truncated"
    : patch;
}
export function available(name: string) {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}
function command(
  cwd: string,
  program: string,
  args: string[],
  input: string,
  signal: AbortSignal,
  progress?: (text: string) => void,
) {
  return new Promise<string>((ok, fail) => {
    const child = spawn(program, args, {
      cwd,
      signal,
      timeout: 600000,
      stdio: "pipe",
    });
    let out = "",
      err = "";
    const stream = progress ? providerOutput(progress) : null;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (s: string) => {
      if (signal.aborted) return;
      if (stream) stream.write(s);
      else out = (out + s).slice(-60000);
    });
    child.stderr.on("data", (s) => {
      err = (err + s).slice(-4000);
    });
    child.on("error", fail);
    child.on("close", (code) => {
      if (signal.aborted) return fail(Error("Stopped"));
      const result = stream?.finish();
      if (result?.error) return fail(Error(result.error));
      if (code !== 0)
        return fail(
          Error(
            (err || out || program + " exited with " + code)
              .trim()
              .slice(-1800),
          ),
        );
      const text = result?.text ?? out;
      if (!text.trim())
        return fail(Error("No final report received from " + program));
      ok(text.trim());
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}
const regression = `
test('ignores a repeated submission', () => {
  const todo = { id: 1, title: 'Get milk' }
  assert.deepEqual(addTodo([todo], todo), [todo])
})
`;
// A fixed, offline exercise. Never execute an imported project's scripts as a demo.
export async function demo(run: Run, step: Stage, signal: AbortSignal) {
  const source = "src/todos.mjs",
    tests = "src/todos.test.mjs";
  const original = readFileSync(join(sample, source), "utf8"),
    before = readFileSync(join(sample, tests), "utf8");
  const fixed = original.replace(
    "  return",
    "  if (list.some(item => item.id === todo.id)) return list\n  return",
  );
  const file = (path: string) => join(run.cwd, path);
  const check = (path: string, text: string) => {
    if (
      realpathSync(file(path)) !== realpathSync(run.cwd) + "/" + path ||
      readFileSync(file(path), "utf8") !== text
    )
      throw Error(
        "Example files changed. Start a new demo from a clean example.",
      );
  };
  if (step.id === "reproduce") {
    check(source, original);
    check(tests, before);
    const count = await command(
      run.cwd,
      process.execPath,
      ["--input-type=module"],
      original + "\nconsole.log(addTodo([{id:1}], {id:1}).length)",
      signal,
    );
    if (count !== "2") throw Error("Could not reproduce the duplicate.");
    return "Confirmed the bug. Submitting the same ID twice inserts two rows. addTodo appends every item without checking its ID.";
  }
  if (step.id === "fix") {
    check(source, original);
    check(tests, before);
    writeFileSync(file(source), fixed);
    writeFileSync(file(tests), before + regression);
    return "Added an ID check before inserting a todo and a regression test for repeated submissions.";
  }
  check(source, fixed);
  check(tests, before + regression);
  if (step.id === "review")
    return "Both changes match the expected patch. Todos with the same title and different IDs are still allowed.";
  if (step.id !== "verify") throw Error("Unsupported example stage");
  const output = await command(
    run.cwd,
    process.execPath,
    ["--test", tests],
    "",
    signal,
  );
  return "All 3 tests passed.\n\n" + output;
}
export type Agent = (
  run: Run,
  worker: Worker,
  instruction: string,
  signal: AbortSignal,
  progress: (text: string, card?: HtmlCard, proposal?: Proposal) => void,
  target: string,
) => Promise<string>;
export const agent: Agent = async (
  run,
  worker,
  instruction,
  signal,
  progress,
  target,
) => {
  const provider = run.provider === "factory" ? worker.provider : run.provider;
  const model = run.provider === "factory" ? worker.model : run.model;
  const context = run.entries
    .filter((e) => ["request", "result", "answer", "route"].includes(e.kind))
    .map((e) => [e.stage, e.kind, e.text].join(" · "))
    .join("\n");
  const guidance = harnessInstructions(provider, run.design);
  const input = [
    ...(run.instructions ? [run.instructions] : []),
    worker.body,
    "Conversation and prior handoffs:",
    context.slice(-30000),
    "Current task:",
    instruction,
  ].join("\n\n");
  const flags = model ? ["--model", model] : [];
  const tools = attachments(run.cwd, progress, target, run.design ?? "project");
  try {
    if (provider === "claude-code")
      return await command(
        run.cwd,
        "claude",
        [
          "-p",
          "--append-system-prompt",
          guidance,
          "--permission-mode",
          ...(run.design
            ? [
                "default",
                "--disallowedTools",
                "Edit",
                "Write",
                "Bash",
                "NotebookEdit",
              ]
            : ["acceptEdits"]),
          "--output-format",
          "stream-json",
          "--verbose",
          "--no-session-persistence",
          ...tools.claude,
          ...flags,
        ],
        input,
        signal,
        progress,
      );
    if (provider === "codex")
      return await command(
        run.cwd,
        "codex",
        [
          "exec",
          "--json",
          "--ephemeral",
          ...tools.codex,
          "-c",
          "developer_instructions=" + JSON.stringify(guidance),
          "--sandbox",
          run.design ? "read-only" : "workspace-write",
          "--color",
          "never",
          ...flags,
          "-",
        ],
        input,
        signal,
        progress,
      );
    throw Error("Unsupported provider.");
  } finally {
    tools.close();
  }
};
