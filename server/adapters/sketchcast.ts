import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, delimiter } from "node:path";
import { Schema } from "effect";
import type { Run } from "../../shared/contracts.ts";
import type { Execution } from "../ports.ts";
import { git, gitWith } from "./workspace.ts";
import { repository, snapshot } from "./checkpoints.ts";
import { readFactory } from "./projects/factory.ts";
import { stageQuestions } from "./stageQuestions.ts";
import { currentTurn } from "../../shared/factoryRun.ts";

const named = Schema.Struct({ name: Schema.String });

const decodeState = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      playbook: Schema.optionalKey(named),
      size: Schema.optionalKey(named),
      stations: Schema.Array(
        Schema.Struct({
          key: Schema.String,
          title: Schema.optionalKey(Schema.String),
          status: Schema.Literals(["todo", "doing", "done", "failed"]),
          round: Schema.optionalKey(Schema.Number),
          note: Schema.optionalKey(Schema.String),
        }),
      ),
      blocked: Schema.optionalKey(
        Schema.Struct({
          reason: Schema.String,
          problems: Schema.optionalKey(
            Schema.Array(
              Schema.Struct({
                title: Schema.String,
                detail: Schema.String,
                where: Schema.optionalKey(Schema.String),
              }),
            ),
          ),
        }),
      ),
    }),
  ),
);

function output(dir: string, file: string, limit: number) {
  const path = join(dir, file);
  const info = lstatSync(path);

  if (!info.isFile() || info.size > limit || realpathSync(path) !== path)
    throw Error("Invalid project runner output: " + file);

  return path;
}

type Report = Parameters<NonNullable<Execution["sketchcast"]>>[3];

function clarification(run: Run, data: ReturnType<typeof decodeState>) {
  const failed = data.stations.find((s) => s.status === "failed");
  const block = data.blocked;

  // Command errors, secret checks and exhausted rework also use "blocked".
  if (
    !failed?.title ||
    !block?.problems?.length ||
    block.reason !== failed.title + " needs you."
  )
    return;

  const stage =
    failed.key === "intake"
      ? failed.key
      : data.playbook?.name + "-" + failed.key;

  if (!run.factory.steps.some((s) => s.id === stage)) return;
  const questions = stageQuestions(block.problems);

  if (questions) return { stage, questions };
}

// Older builds recorded the status path as an error. Reopen only an unresolved
// local turn whose private output and original request both match the log.
export function savedClarification(home: string, run: Run) {
  if (
    !run.factory.sketchcastRunner ||
    run.status !== "failed" ||
    run.archived ||
    run.organization?.settled ||
    run.remote ||
    run.paired ||
    run.cloud ||
    run.questions?.length
  )
    return;
  const turn = currentTurn(run);
  const error = turn.at(-1);
  const prefix = "Starting project runner · ";

  const log = turn.findLast(
    (e) => e.kind === "log" && e.text.startsWith(prefix),
  );

  if (!log || error?.kind !== "error") return;
  const dir = log.text.slice(prefix.length);

  try {
    if (
      dirname(dir) !== join(realpathSync(home), "factory-runs") ||
      !/\/run-[A-Za-z0-9]{6}$/.test(dir) ||
      !error.text.endsWith(
        " needs you. Review " + join(dir, "out/status.md"),
      ) ||
      readFileSync(output(dir, "request.md", 512 * 1024), "utf8") !==
        turn[0].text
    )
      return;

    const data = decodeState(
      readFileSync(output(dir, "out/state.json", 1024 * 1024), "utf8"),
    );

    const pending = clarification(run, data);

    if (pending?.stage === run.stage) return pending;
  } catch {
    // Missing or invalid artifacts leave the original failure in history.
  }
}

function readProgress(run: Run, report: Report) {
  const seen = new Set<string>();
  let route = "";

  return (dir: string, file: string) => {
    const data = decodeState(
      readFileSync(output(dir, file, 1024 * 1024), "utf8"),
    );

    const book = data.playbook?.name;
    const size = data.size?.name;
    const stages = run.factory.steps;

    if (book && stages.some((s) => s.id.startsWith(book + "-"))) {
      // Use the runner's station list. A small change can omit stages
      // and the runner may expand the route later.
      const ids = data.stations
        .map(({ key }) =>
          key === "intake" || key === "ship" ? key : book + "-" + key,
        )
        .filter((id) => stages.some((step) => step.id === id));

      const plan = {
        playbook: book,
        size: size?.slice(0, 40) ?? "",
        stages: ids,
      };

      const current = JSON.stringify(plan);

      if (current !== route && ids.some((id) => id.startsWith(book + "-"))) {
        route = current;
        report(
          "log",
          "intake",
          "Blueprint route · " + [book, plan.size].filter(Boolean).join(" · "),
          plan,
        );
      }
    }

    for (const item of data.stations) {
      if (item.status === "todo" || item.key === "setup" || item.key === "ship")
        continue;
      const id = item.key === "intake" ? "intake" : book + "-" + item.key;
      const step = stages.find((s) => s.id === id);

      if (!step) continue;
      const key = id + "/" + (item.round ?? 1);

      if (!seen.has(key)) {
        seen.add(key);
        report("running", id, step.worker);
        const worker = run.factory.workers.find((w) => w.id === step.worker);

        for (const hook of worker?.role === "foreman"
          ? []
          : (worker?.hooks ?? [])) {
          if (hook.diagnostic) report("hook", id, hook.diagnostic);

          const names = [
            ...hook.afterWorker.map((rule) => rule.name),
            ...hook.afterPass
              .filter((rule) => rule.stages.includes(id))
              .flatMap((rule) => rule.checks),
          ];

          if (names.length) report("hook", id, "Hooks · " + names.join(" · "));
        }
      }

      if (item.status === "done" && !seen.has(key + "/done")) {
        seen.add(key + "/done");
        report(
          "result",
          id,
          step.label +
            " complete" +
            (item.note ? " · " + item.note.slice(0, 80) : ""),
        );
      }
    }

    return data;
  };
}

function launch(
  root: string,
  dir: string,
  at: string,
  signal: AbortSignal,
  progress: ReturnType<typeof readProgress>,
  report: Report,
) {
  return new Promise<number>((resolve, reject) => {
    signal.throwIfAborted();
    const env: NodeJS.ProcessEnv = {};

    for (const key of [
      "HOME",
      "USER",
      "LANG",
      "TMPDIR",
      "SHELL",
      "TERM",
      "CLAUDE_CONFIG_DIR",
      "PNPM_HOME",
      "XDG_CONFIG_HOME",
    ])
      if (process.env[key]) env[key] = process.env[key];
    env.PATH = [dirname(process.execPath), process.env.PATH]
      .filter(Boolean)
      .join(delimiter);

    const child = spawn(
      process.execPath,
      [
        ".github/factory/local.mjs",
        "--file",
        join(dir, "request.md"),
        "--dir",
        dir,
        "--at",
        at,
      ],
      { cwd: root, env, detached: true, stdio: ["ignore", "pipe", "pipe"] },
    );

    function stop() {
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* Already exited. */
        }
      }
    }

    signal.addEventListener("abort", stop, { once: true });
    const timeout = setTimeout(stop, 6 * 60 * 60 * 1000);
    const file = "tree/.factory/state.json";
    let last = "";

    function update() {
      if (signal.aborted) return;

      try {
        progress(dir, file);
      } catch {
        // The runner rewrites its live file. The final state is validated separately.
      }
    }

    const timer = setInterval(update, 300);
    let diagnostics = "";
    child.stderr.setEncoding("utf8").on("data", (part: string) => {
      diagnostics = (diagnostics + part).slice(-4096);
    });
    child.stdout.setEncoding("utf8").on("data", (part: string) => {
      if (signal.aborted) return;

      if (part.includes("Installing the project") && !last) {
        last = "Installing dependencies";
        report("log", "", last);
      }

      if (part.includes("===") || part.includes("Blueprint route:")) update();
    });
    child.once("error", reject);
    child.once("close", (code) => {
      clearTimeout(timeout);
      clearInterval(timer);
      signal.removeEventListener("abort", stop);

      if (signal.aborted) return reject(Error("Factory stopped."));

      if (code !== 0 && !existsSync(join(dir, "out/state.json"))) {
        const hint = /Cannot find package 'yaml'/.test(diagnostics)
          ? "Install the project runner dependencies with npm ci --prefix .github/factory --ignore-scripts."
          : /ENOENT|not found/.test(diagnostics)
            ? "Check that node, pnpm, npm, Claude Code and ffmpeg are available."
            : "Check the project runner, dependencies and local Claude sign-in.";

        return reject(
          Error("Local factory stopped. " + hint + " Run directory: " + dir),
        );
      }

      resolve(code ?? 1);
    });
  });
}

export function sketchcast(home: string): NonNullable<Execution["sketchcast"]> {
  return async (run, root, signal, report) => {
    const request = run.entries.findLast((e) => e.kind === "request");

    if (
      !request ||
      request.attachments?.length ||
      request.threadAccess?.length ||
      request.compactRequest
    )
      throw Error("The project runner accepts text requests only.");

    if (
      !run.factory.sketchcastRunner ||
      readFactory(root)?.sketchcastRunner !== run.factory.sketchcastRunner
    )
      throw Error(
        "Project runner changed. Refresh the project and review its local runner.",
      );
    const parent = join(home, "factory-runs");
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    const dir = mkdtempSync(join(realpathSync(parent), "run-"));
    writeFileSync(join(dir, "request.md"), request.text, { mode: 0o600 });
    const before = snapshot(home, run);

    // The local runner clones a commit. Include preceding edits without touching
    // the user's index, moving a branch or publishing the synthetic commit.
    const clean =
      before.tree === git(run.cwd, "rev-parse", before.head + "^{tree}").trim();

    if (!clean) {
      // Checkpoint objects are private. Materialize the same tree in the
      // source repository so the local clone can resolve its input commit.
      const { index, temp } = repository(home, run);

      try {
        copyFileSync(index, temp);
        const env = { GIT_INDEX_FILE: temp };
        gitWith(run.cwd, env, "add", "--all", "--", ".");

        if (gitWith(run.cwd, env, "write-tree").trim() !== before.tree)
          throw Error("Worktree changed while preparing the factory input.");
      } finally {
        rmSync(temp, { force: true });
      }
    }

    const at = clean
      ? before.head
      : gitWith(
          run.cwd,
          {
            GIT_AUTHOR_NAME: "Factory Code",
            GIT_AUTHOR_EMAIL: "local@localhost",
            GIT_COMMITTER_NAME: "Factory Code",
            GIT_COMMITTER_EMAIL: "local@localhost",
          },
          "commit-tree",
          before.tree,
          "-p",
          before.head,
          "-m",
          "Local factory input",
        ).trim();

    const progress = readProgress(run, report);
    report("log", "", "Starting project runner · " + dir);
    const code = await launch(root, dir, at, signal, progress, report);
    signal.throwIfAborted();
    const final = progress(dir, "out/state.json");
    const pending = clarification(run, final);

    if (pending) return pending;

    if (
      code !== 0 ||
      final.blocked ||
      final.stations.some((s) => s.status === "failed")
    )
      throw Error(
        (final.blocked?.reason.slice(0, 320) || "The local factory stopped.") +
          " Review " +
          join(dir, "out/status.md"),
      );

    if (
      !final.playbook ||
      !final.stations.some((s) => s.key === "intake" && s.status === "done") ||
      !final.stations.some(
        (s) =>
          s.key !== "setup" &&
          s.key !== "intake" &&
          s.key !== "ship" &&
          s.status === "done",
      ) ||
      final.stations.some((s) => s.key !== "ship" && s.status !== "done")
    )
      throw Error(
        "The project runner did not finish its blueprint route. Review " + dir,
      );
    report("running", "ship", "foreman");
    const patch = output(dir, "out/change.patch", 20 * 1024 * 1024);
    const now = snapshot(home, run);

    if (before.head !== now.head || before.tree !== now.tree)
      throw Error(
        "The worktree changed during the run. Review the unapplied patch at " +
          patch,
      );

    try {
      git(run.cwd, "apply", "--check", "--", patch);
      git(run.cwd, "apply", "--", patch);
    } catch {
      throw Error("Could not apply the factory patch. Review " + patch);
    }

    // Only the disposable clone is redundant after successful collection.
    rmSync(join(dir, "tree"), { recursive: true, force: true, maxRetries: 1 });

    return (
      "Applied the " +
      final.playbook.name +
      " patch to your worktree. Review the changes before publishing.\n\nFactory output: " +
      join(dir, "out")
    );
  };
}
