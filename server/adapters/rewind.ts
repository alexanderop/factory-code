import { copyFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Project, Run } from "../../shared/contracts.ts";
import { repository, checkpointDir, names } from "./checkpoints.ts";
import { git } from "./workspace.ts";

function common(path: string) {
  return realpathSync(
    git(
      path,
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ).trimEnd(),
  );
}

// Only update the disposable index. Staged content and refs stay in the real repository.
export function rewindFiles(
  home: string,
  run: Run,
  project: Project,
  index: number,
  runs: readonly Run[],
  apply?: { revision: string; save: () => void },
) {
  const point = run.checkpoints?.find((p) => p.index === index);
  const target = point?.before?.tree;

  if (!target || !point || (point.cwd && point.cwd !== run.cwd))
    throw Error("No starting checkpoint in this workspace.");

  if (
    run.inPlace ||
    run.folder ||
    project.id !== run.project ||
    realpathSync(run.cwd) !== join(realpathSync(home), "worktrees", run.id) ||
    common(project.path) !== common(run.cwd) ||
    git(run.cwd, "branch", "--show-current").trim() !== run.branch
  )
    throw Error("File restore requires the original managed worktree.");

  const folder = realpathSync(run.cwd);

  for (const other of runs) {
    if (other.id === run.id || other.cloud || other.remote || !other.cwd)
      continue;
    let path = other.cwd;

    try {
      path = realpathSync(path);
    } catch {
      /* Missing folders can still match by path. */
    }

    if (path === folder || other.cwd === run.cwd)
      throw Error("Another thread shares this worktree.");
  }

  const owner = point.owner ?? run.id;

  const {
    index: live,
    temp,
    head,
    call,
  } = repository(home, { ...run, id: owner });

  try {
    copyFileSync(live, temp);

    if (
      call("ls-files", "-u") ||
      call("ls-files", "-v", "-z")
        .split("\0")
        .some((row) => /^[Sa-z] /.test(row))
    )
      throw Error(
        "Resolve conflicts and disable sparse or hidden index entries before restoring.",
      );
    const staged = call("write-tree").trim();
    call("add", "--all", "--", ".");
    const current = call("write-tree").trim();
    const revision = JSON.stringify([owner, head, staged, current, target]);

    if (apply && revision !== apply.revision)
      throw Error("Files or staging changed. Review the message again.");

    for (const tree of [current, target])
      if (
        call("ls-tree", "-r", "-z", tree)
          .split("\0")
          .some((row) => row.startsWith("160000 "))
      )
        throw Error(
          "File restore is unavailable with submodules or nested repositories.",
        );

    const paths = [...names(call, current, target)];

    // A successful dry run can still discard an ignored file in the way
    // of a tracked checkout. Also protect ignored directories and parents.
    const normalized = (path: string) =>
      path.normalize("NFC").toLowerCase().replace(/\/$/, "");

    const ignored = new Set(
      call(
        "ls-files",
        "--others",
        "--ignored",
        "--exclude-standard",
        "--directory",
        "-z",
      )
        .split("\0")
        .filter(Boolean)
        .map(normalized),
    );

    const parents = new Set<string>();

    function overlaps(path: string, names: Set<string>) {
      for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1))
        if (names.has(path.slice(0, i))) return true;

      return names.has(path);
    }

    for (const path of ignored)
      for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1))
        parents.add(path.slice(0, i));

    if (
      paths
        .map(normalized)
        .some((path) => overlaps(path, ignored) || parents.has(path))
    )
      throw Error(
        "Ignored files overlap the restore. Move them out of the way first.",
      );
    const review = { revision, count: paths.length, paths: paths.slice(0, 60) };

    const prepare = (from: string, to: string) =>
      call("read-tree", "-m", "-u", "--dry-run", from, to);

    const restore = (from: string, to: string) => {
      call("read-tree", "-m", "-u", from, to);

      // Changing .gitignore can expose previously ignored files. Never add
      // them to this index or include them in a reverse checkout.
      const remaining = new Set(
        call("ls-files", "--others", "--exclude-standard", "-z").split("\0"),
      );

      if (
        call("write-tree").trim() !== to ||
        call("diff-files", "--no-ext-diff", "--name-only", "-z") ||
        paths.some((path) => remaining.has(path))
      )
        throw Error("Restored file contents did not match the checkpoint.");
    };

    prepare(current, target);

    if (!apply) return review;

    if (!paths.length) {
      apply.save();

      return review;
    }

    // Keep an object reference for manual recovery even if the process exits mid-checkout.
    const record = join(
      checkpointDir(home, owner),
      "before-rewind-" + crypto.randomUUID() + ".json",
    );

    writeFileSync(
      record,
      JSON.stringify({ cwd: run.cwd, head, current, target }),
      { flag: "wx", mode: 0o600 },
    );

    try {
      restore(current, target);
      apply.save();
    } catch (error) {
      try {
        prepare(target, current);
        restore(target, current);
      } catch {
        throw Error(
          "Could not verify recovery. Inspect the worktree and recovery record at " +
            record,
        );
      }

      throw error;
    }

    return review;
  } finally {
    rmSync(temp, { force: true });
    rmSync(temp + ".lock", { force: true });
  }
}
