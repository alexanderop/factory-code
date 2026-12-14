import { scrollback } from "../server/adapters/scrollback.ts";
import { createProject } from "../server/adapters/projects/create.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { it, expect, afterEach } from "vitest";
import { initExample } from "./example.ts";
import { git } from "../server/adapters/workspace.ts";
import { worktreeFiles } from "../server/adapters/files.ts";
import { FileRequest } from "../shared/files.ts";

it("retains complete trailing shell lines and clips a large line at a UTF-8 boundary", () => {
  const output = scrollback(3, 14);
  output.append("1\n2\n3\n4\n");
  expect(output.read()).toBe("2\n3\n4\n");
  output.append("5");
  expect(output.read()).toBe("3\n4\n5");
  output.append("🚦".repeat(4));
  expect(output.read()).toBe("🚦".repeat(3));
  output.append("\r\n");
  expect(output.read()).toBe("🚦".repeat(3) + "\r\n");
  output.append("X".repeat(10000));
  expect(output.recent()).toBe("X".repeat(14));
});

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function project() {
  const root = mkdtempSync(join(tmpdir(), "factory-code-files-"));
  roots.push(root);

  return initExample(root);
}

const read = (cwd: string, path: string) =>
  worktreeFiles(cwd, FileRequest.cases.Read.make({ path })).file;

it("excludes ignored files, Git internals, traversal, binary data and symlinks", () => {
  const cwd = project();
  writeFileSync(join(cwd, ".gitignore"), "private.txt\n");
  writeFileSync(join(cwd, "private.txt"), "secret");
  writeFileSync(join(cwd, "binary.dat"), Buffer.from([1, 0, 2]));
  symlinkSync(join(cwd, "private.txt"), join(cwd, "linked"));
  const { paths } = worktreeFiles(cwd, FileRequest.cases.List.make({}));
  expect(paths).toContain("src/todos.mjs");
  expect(paths).not.toContain("private.txt");

  for (const path of [
    "../private.txt",
    "private.txt",
    ".git/config",
    "binary.dat",
    "linked",
  ])
    expect(() => read(cwd, path)).toThrow();
});

it("creates and moves large documents without replacing paths or escaping the workspace", () => {
  const cwd = project();

  const create = (path: string) =>
    worktreeFiles(
      cwd,
      FileRequest.cases.Create.make({ path, revision: "new" }),
    );

  const path = "nested/draft.txt";
  const revision = create(path).file!.revision;
  writeFileSync(join(cwd, ".gitignore"), "private/\n");
  symlinkSync(tmpdir(), join(cwd, "outside"));

  for (const bad of [
    path,
    "../escape",
    ".git/config",
    "private/notes",
    "outside/escape",
    "/absolute",
  ])
    expect(() => create(bad)).toThrow();
  const text = "x".repeat(1024 * 1024);

  const saved = worktreeFiles(
    cwd,
    FileRequest.cases.Save.make({ path, text, revision }),
  ).file!;

  const move = (revision: string, destination = "new/final.txt") =>
    worktreeFiles(
      cwd,
      FileRequest.cases.Move.make({ path, destination, revision }),
    );

  expect(() => move(revision)).toThrow(/changed/);
  expect(() => move(saved.revision, ".gitignore")).toThrow();
  expect(move(saved.revision).file?.text).toBe(text);
  expect(() => read(cwd, path)).toThrow();
});

it("preserves CRLF files and refuses stale versions or oversized saves", () => {
  const cwd = project();
  const path = "hello world.txt";
  writeFileSync(join(cwd, path), "hello\r\n");
  const file = read(cwd, path);

  if (!file) throw Error("No file");

  const save = (text: string) =>
    worktreeFiles(
      cwd,
      FileRequest.cases.Save.make({ path, text, revision: file.revision }),
    );

  expect(file.text).toBe("hello\n");
  expect(() => save("a".repeat(4 * 1024 * 1024 + 1))).toThrow(/4 MiB/);
  save("world\n");
  expect(() => save("stale")).toThrow(/changed on disk/);
  expect(readFileSync(join(cwd, path), "utf8")).toBe("world\r\n");
  expect(git(cwd, "status", "--short")).toContain("hello world.txt");
});

it("creates only unused project folders and leaves existing files intact", async () => {
  const home = project();
  const projectPath = join(home, "projects", "new-project");
  await createProject(home, "new-project", null);
  const marker = join(projectPath, "README.md");
  writeFileSync(marker, "user changes");
  await expect(createProject(home, "new-project", null)).rejects.toThrow(
    /unused name/,
  );
  await expect(createProject(home, "../other", null)).rejects.toThrow(
    /folder name/,
  );
  await expect(
    createProject(home, "bad", "https://secret@example.com/project"),
  ).rejects.toThrow(/without credentials/);
  await expect(
    createProject(home, "retry", join(home, "missing")),
  ).rejects.toThrow();
  await createProject(home, "retry", null);
  await expect(
    createProject(home, "new-project", null, join(home, "projects")),
  ).rejects.toThrow(/unused name/);
  await expect(
    createProject(home, "new-project", null, join(home, "missing")),
  ).rejects.toThrow(/existing parent/);
  await expect(
    createProject(home, "new-project", null, "../relative"),
  ).rejects.toThrow(/existing parent/);
  expect(readFileSync(marker, "utf8")).toBe("user changes");
});
