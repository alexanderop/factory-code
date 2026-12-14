import { copyFileSync, mkdirSync, rmSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Run } from "../../shared/contracts.ts";
import type { Snapshot } from "../../shared/git.ts";
import { git, gitWith } from "./workspace.ts";

const logFormat = "--format=%H%x09%gD%x09%gs";

const diffFlags = [
  "--no-ext-diff",
  "--no-textconv",
  "--no-color",
  "--no-renames",
  "--src-prefix=a/",
  "--dst-prefix=b/",
];

export function checkpointDir(home: string, id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw Error("Invalid thread.");

  return resolve(home, "checkpoints", id);
}

// The index is disposable. New blobs and trees live outside the user's repository.
// Existing commits remain readable from the project's object database.
export function repository(home: string, run: Run) {
  const { cwd } = run;

  const [root, objects, index, head] = git(
    cwd,
    "rev-parse",
    "--path-format=absolute",
    "--show-toplevel",
    "--git-path",
    "objects",
    "--git-path",
    "index",
    "HEAD",
  )
    .trimEnd()
    .split("\n");

  if (!head || realpathSync(root) !== realpathSync(cwd))
    throw Error("Missing worktree.");
  const folder = checkpointDir(home, run.id);
  const store = join(folder, "objects");
  mkdirSync(store, { recursive: true, mode: 0o700 });
  const temp = join(folder, crypto.randomUUID() + ".index");

  const env = {
    GIT_INDEX_FILE: temp,
    GIT_OBJECT_DIRECTORY: store,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects),
    GIT_OPTIONAL_LOCKS: "0",
  };

  const call = (...args: string[]) =>
    gitWith(
      cwd,
      env,
      "-c",
      "core.splitIndex=false",
      "-c",
      "core.quotePath=false",
      "-c",
      "diff.relative=false",
      "--literal-pathspecs",
      ...args,
    );

  return { index, temp, head, call };
}

export function snapshot(home: string, run: Run): Snapshot {
  const { index, temp, head, call } = repository(home, run);

  try {
    copyFileSync(index, temp);
    call("add", "--all", "--", ".");
    const tree = call("write-tree").trim();

    const reflog = call(
      "reflog",
      "show",
      "--date=raw",
      logFormat,
      "-1",
      "HEAD",
    ).trimEnd();

    return { tree, head, reflog };
  } finally {
    rmSync(temp, { force: true });
    rmSync(temp + ".lock", { force: true });
  }
}

type Git = (...args: string[]) => string;

export function names(call: Git, from: string, to: string) {
  return new Set(
    call("diff", ...diffFlags, "--name-only", "-z", from, to, "--")
      .split("\0")
      .filter(Boolean),
  );
}

// Only inspect reflog activity between the two captures, never later operations.
function movement(call: Git, before: Snapshot, after: Snapshot) {
  const history = call("reflog", "show", "--date=raw", logFormat, "HEAD")
    .trimEnd()
    .split("\n");

  const start = history.indexOf(after.reflog);
  const end = history.indexOf(before.reflog, start + 1);

  if (start < 0 || end < 0) return [];

  return history.slice(start, end).map((row) => {
    const [sha, , ...message] = row.split("\t");

    return { sha, message: message.join("\t") };
  });
}

function comparison(call: Git, before: Snapshot, after: Snapshot) {
  if (before.head === after.head) return { base: before.tree };
  const moves = movement(call, before, after);

  const checkout = moves.find((m) =>
    m.message.startsWith("checkout: moving from "),
  );

  if (checkout) return { base: checkout.sha };

  const sync = moves.find((m) =>
    /^(merge|pull)\b.*Fast-forward|^rebase .*?\(start\):/.test(m.message),
  );

  if (sync) {
    const fork = call("merge-base", before.head, sync.sha).trim();
    const incoming = names(call, fork, sync.sha);
    const own = names(call, fork, before.head);
    const edited = names(call, sync.sha, after.tree);

    const paths = [...names(call, before.tree, after.tree)].filter(
      (path) => !incoming.has(path) || own.has(path) || edited.has(path),
    );

    return { base: before.tree, paths };
  }

  // A merge imports files from another history. Retain the paths edited on this
  // branch, including conflicts resolved by accepting the incoming version.
  const range = before.head + ".." + after.head;

  const merges = call(
    "rev-list",
    "--first-parent",
    "--merges",
    "--parents",
    range,
  ).trim();

  if (!merges) return { base: before.tree };

  const authored = new Set(
    call(
      "log",
      "--first-parent",
      "--no-merges",
      "--format=",
      "--name-only",
      "-z",
      range,
    )
      .split("\0")
      .filter(Boolean),
  );

  for (const path of names(call, after.head, after.tree)) authored.add(path);

  for (const path of names(call, before.head, before.tree)) authored.add(path);

  for (const line of merges.split("\n")) {
    const [merge, ours, ...others] = line.split(" ");

    for (const other of others) {
      const fork = call("merge-base", ours, other).trim();
      const local = names(call, fork, ours);
      const resolved = names(call, other, merge);

      for (const path of names(call, ours, merge))
        if (local.has(path) || resolved.has(path)) authored.add(path);
    }
  }

  return { base: before.tree, paths: [...authored] };
}

export function turnPatch(home: string, run: Run, index: number) {
  const item = run.checkpoints?.find((c) => c.index === index);

  if (!item || run.entries[index]?.kind !== "request")
    throw Error("Choose a recorded turn.");

  if (!item.before || !item.after)
    throw Error(item.warning || "This turn has not finished.");

  const { call } = repository(home, {
    ...run,
    id: item.owner ?? run.id,
    cwd: item.cwd ?? run.cwd,
  });

  const { base, paths } = comparison(call, item.before, item.after);

  if (paths && !paths.length) return "";

  return call(
    "diff",
    ...diffFlags,
    base,
    item.after.tree,
    "--",
    ...(paths ?? []),
  );
}
