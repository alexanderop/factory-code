import { execFile } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { cloneSource, projectName } from "../../../shared/projectPicker.ts";
import { git, inspect, resolvePath } from "../workspace.ts";

function clone(cwd: string, source: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    execFile(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        "clone",
        "--no-local",
        "--",
        source,
        ".",
      ],
      {
        cwd,
        signal,
        timeout: 180000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (error) => {
        if (error)
          reject(
            Error(
              "Clone failed. Check the URL, repository access and Git credentials.",
            ),
          );
        else resolve();
      },
    );
  });
}

const create = Effect.fn("Projects.create")(function* (
  home: string,
  name: string,
  source: string | null,
  parent?: string,
) {
  const root =
    parent === undefined
      ? join(home, "projects")
      : yield* Effect.try({
          try: () => realpathSync(resolvePath(parent)),
          catch: () =>
            Error("Choose an existing parent directory for this project."),
        });

  if (!projectName.test(name))
    return yield* Effect.fail(
      Error(
        "Use a folder name of up to 80 letters, numbers, dots, dashes or underscores. Start with a letter or number.",
      ),
    );

  if (source !== null && !cloneSource.test(source))
    return yield* Effect.fail(
      Error(
        "Use an HTTPS URL without credentials, git@host:path or an absolute local path.",
      ),
    );
  const target = join(root, name);
  yield* Effect.try({
    try: () => {
      if (parent === undefined)
        mkdirSync(root, { recursive: true, mode: 0o700 });
      mkdirSync(target, { mode: 0o700 });
    },
    catch: () =>
      Error(
        "Cannot create the project folder. Choose an unused name and check access to " +
          root,
      ),
  });

  return yield* Effect.gen(function* () {
    if (source !== null)
      yield* Effect.tryPromise((signal) => clone(target, source, signal));
    else
      yield* Effect.try(() => {
        git(target, "init", "-b", "main");
        writeFileSync(join(target, "README.md"), "# " + name + "\n", {
          flag: "wx",
        });
        git(target, "add", "README.md");
        git(
          target,
          "-c",
          "user.name=Factory Code",
          "-c",
          "user.email=factory-code@localhost",
          "commit",
          "-m",
          "Initialize " + name,
        );
      });

    return yield* Effect.try(() => inspect(crypto.randomUUID(), target));
  }).pipe(
    Effect.onError(() =>
      // Never recursively remove a user-selected path on failure.
      Effect.sync(() => {
        if (parent === undefined)
          rmSync(target, { recursive: true, force: true });
      }),
    ),
  );
});

export const createProject = (
  home: string,
  name: string,
  source: string | null,
  parent?: string,
) =>
  Effect.runPromise(create(home, name.trim(), source?.trim() ?? null, parent));
