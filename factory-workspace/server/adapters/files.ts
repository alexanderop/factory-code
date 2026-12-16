import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  linkSync,
  unlinkSync,
  mkdirSync,
  closeSync,
  openSync,
  fstatSync,
  readSync,
  createReadStream,
  constants,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  documentKind,
  documentLimit,
  headerMatches,
} from "../../shared/documents.ts";
import { FileRequest, type FileResult } from "../../shared/files.ts";
import { checkFolder } from "./projects/scratch.ts";
import { git } from "./workspace.ts";

const limit = 4 * 1024 * 1024;

function checkedPath(root: string, path: string) {
  let target = root;

  for (const name of path.split("/")) {
    if (!name || name === ".." || name === "." || name.toLowerCase() === ".git")
      throw Error("Invalid file path.");
    target = join(target, name);

    if (lstatSync(target).isSymbolicLink())
      throw Error("Symbolic links cannot be opened.");
  }

  return target;
}

function openText(root: string, path: string) {
  const target = checkedPath(root, path);
  const stat = lstatSync(target);

  if (!stat.isFile() || stat.size > limit)
    throw Error("Open a regular text file up to 4 MiB.");
  const bytes = readFileSync(target);
  const raw = bytes.toString("utf8");

  if (raw.includes("\0") || !Buffer.from(raw).equals(bytes))
    throw Error("Only UTF-8 text files can be edited.");
  const crlf = raw.includes("\r\n");
  const text = raw.replaceAll("\r\n", "\n");

  if (text.includes("\r") || (crlf && raw !== text.replaceAll("\n", "\r\n")))
    throw Error("This file has unsupported line endings.");

  const revision = createHash("sha256")
    .update(JSON.stringify([root, path]))
    .update(bytes)
    .update(String(stat.mode))
    .digest("hex");

  return {
    file: { path, text, revision },
    crlf,
    mode: stat.mode & 0o777,
    target,
  };
}

function folderPaths(root: string) {
  const paths: string[] = [];
  const pending = [""];
  let scanned = 0;

  while (pending.length) {
    const prefix = pending.pop()!;

    for (const entry of readdirSync(join(root, prefix), {
      withFileTypes: true,
    })) {
      if (++scanned > 20000)
        throw Error(
          "Too many files to browse. Initialize Git and configure .gitignore.",
        );

      if (
        entry.isSymbolicLink() ||
        entry.name.toLowerCase() === ".git" ||
        entry.name === "node_modules"
      )
        continue;
      const path = prefix + entry.name;

      if (entry.isDirectory()) pending.push(path + "/");
      else if (entry.isFile()) paths.push(path);
    }
  }

  return paths.sort();
}

function worktreeIndex(cwd: string, folder: boolean) {
  if (folder) checkFolder(cwd);
  const root = realpathSync(cwd);

  if (
    !folder &&
    realpathSync(git(root, "rev-parse", "--show-toplevel").trim()) !== root
  )
    throw Error("Missing worktree.");

  const paths = folder
    ? folderPaths(root)
    : git(
        root,
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "--deduplicate",
        "-z",
      )
        .split("\0")
        .filter(Boolean)
        .sort();

  return { paths, root };
}

export function openDocument(cwd: string, path: string, folder = false) {
  const kind = /\.svg$/i.test(path) ? "media" : documentKind(path);

  if (!kind) throw Error("Choose a PDF, media file, archive or SQLite file.");
  const { paths, root } = worktreeIndex(cwd, folder);

  if (!paths.includes(path)) throw Error("Choose a file in this workspace.");
  const target = checkedPath(root, path);

  if (!lstatSync(target).isFile()) throw Error("Choose a regular file.");

  const fd = openSync(
    target,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );

  try {
    const stat = fstatSync(fd);

    if (!stat.isFile() || stat.nlink !== 1)
      throw Error("Choose a regular file without links.");

    if (stat.size > documentLimit)
      throw Error("Document previews support up to 64 MiB.");
    const header = Buffer.alloc(512);
    const length = readSync(fd, header, 0, 512, 0);

    if (!headerMatches(kind, header.subarray(0, length))) {
      if (kind === "sqlite")
        throw Error("This file is not a readable SQLite database.");

      if (kind === "pdf") throw Error("This file is not a PDF.");
      throw Error("Invalid archive header.");
    }

    return {
      type: kind === "pdf" ? "application/pdf" : "application/octet-stream",
      size: stat.size,
      stream: createReadStream(target, {
        fd,
        start: 0,
        end: stat.size - 1,
        autoClose: true,
      }),
    };
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

function newPath(root: string, path: string, folder: boolean) {
  const parts = path.split("/");

  if (
    path.length > 4096 ||
    parts.some(
      (p) =>
        !p ||
        p === "." ||
        p === ".." ||
        p.toLowerCase() === ".git" ||
        /[\p{Cc}\\]/u.test(p) ||
        (folder && p === "node_modules"),
    )
  )
    throw Error("Choose a relative path inside the workspace.");

  if (!folder) {
    try {
      git(root, "check-ignore", "--no-index", "--", "./" + path);
    } catch (error) {
      if (!(error instanceof Error && "status" in error && error.status === 1))
        throw error;

      return preparePath(root, parts);
    }

    throw Error("Choose an unignored file path.");
  }

  return preparePath(root, parts);
}

function preparePath(root: string, parts: string[]) {
  let parent = root;

  for (const name of parts.slice(0, -1)) {
    parent = join(parent, name);

    if (!lstatSync(parent, { throwIfNoEntry: false })) mkdirSync(parent);

    if (!lstatSync(parent).isDirectory())
      throw Error("Choose a directory without links.");
  }

  const next = join(parent, parts.at(-1)!);

  if (lstatSync(next, { throwIfNoEntry: false }))
    throw Error("A file already exists at this path.");

  return next;
}

export function worktreeFiles(
  cwd: string,
  request: FileRequest,
  folder = false,
): FileResult {
  const { paths, root } = worktreeIndex(cwd, folder);

  if (FileRequest.guards.List(request)) return { paths, file: null };
  const { path } = request;

  if (FileRequest.guards.Create(request) || FileRequest.guards.Move(request)) {
    const move = FileRequest.guards.Move(request);
    const next = move ? request.destination : path;

    if (paths.includes(next)) throw Error("Choose an unused path.");

    if (move) {
      if (!paths.includes(path))
        throw Error("Choose a file in this workspace.");
      const source = checkedPath(root, path);
      const info = lstatSync(source);

      if (!info.isFile() || info.nlink !== 1)
        throw Error("Choose a regular file without links.");

      if (
        !documentKind(path) &&
        openText(root, path).file.revision !== request.revision
      )
        throw Error("File changed before move. Reload it first.");

      if (documentKind(path) !== documentKind(next))
        throw Error("Keep the file format when moving this file.");
      const target = newPath(root, next, folder);
      linkSync(source, target);

      try {
        unlinkSync(source);
      } catch (error) {
        unlinkSync(target);
        throw error;
      }
    } else {
      if (documentKind(path))
        throw Error("Create a text file or move an existing binary file.");
      writeFileSync(newPath(root, path, folder), "", { flag: "wx" });
    }

    return {
      paths: worktreeIndex(cwd, folder).paths,
      file: documentKind(next) ? null : openText(root, next).file,
    };
  }

  if (!paths.includes(path)) throw Error("Choose a file in this workspace.");
  const current = openText(root, path);

  if (FileRequest.guards.Read(request))
    return { paths: [], file: current.file };

  if (current.file.revision !== request.revision)
    throw Error("File changed on disk. Copy your edits before reloading.");

  const source = current.crlf
    ? request.text.replaceAll("\n", "\r\n")
    : request.text;

  if (Buffer.byteLength(source) > limit || /[\0\r]/.test(request.text))
    throw Error("Use plain text up to 4 MiB.");
  const temp = current.target + "." + randomUUID() + ".tmp";
  writeFileSync(temp, source, { flag: "wx", mode: current.mode });

  try {
    if (openText(root, path).file.revision !== request.revision)
      throw Error("File changed before save.");
    renameSync(temp, current.target);
  } finally {
    rmSync(temp, { force: true });
  }

  return { paths: [], file: openText(root, path).file };
}
