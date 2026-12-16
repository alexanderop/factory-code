import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

export const root = NodePath.resolve(import.meta.dirname, "..");
export const local = NodePath.join(root, ".local");
export const workspace = NodePath.resolve(root, "../../factory-workspace");

export function factoryModule(path) {
  return import(NodeURL.pathToFileURL(NodePath.join(workspace, path)).href);
}

export function sandbox({ bug = false, fresh = false, base = local } = {}) {
  const suffix = fresh ? "-" + Date.now() : "";
  const path = NodePath.join(base, "mini-linear" + (bug ? "-bug" : "") + suffix);
  const git = (...args) =>
    NodeChildProcess.execFileSync("git", args, { cwd: path, encoding: "utf8" }).trim();
  if (NodeFS.existsSync(path)) {
    if (!NodeFS.existsSync(NodePath.join(path, ".git", "mini-linear-sandbox")))
      throw Error("Existing directory is not a prepared sandbox. Use --fresh.");
    return path;
  }
  NodeFS.mkdirSync(path, { recursive: true });
  for (const name of [
    "src",
    "tests",
    "factory",
    "index.html",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "tsconfig.json",
    "vite.config.ts",
    "playwright.config.ts",
    ".gitignore",
  ]) {
    NodeFS.cpSync(NodePath.join(root, name), NodePath.join(path, name), { recursive: true });
  }
  NodeFS.cpSync(NodePath.join(root, "PROJECT.md"), NodePath.join(path, "README.md"));
  const pkg = JSON.parse(NodeFS.readFileSync(NodePath.join(path, "package.json"), "utf8"));
  for (const key of ["sandbox", "sandbox:bug", "demo", "demo:t3", "test:factory"])
    delete pkg.scripts[key];
  NodeFS.writeFileSync(NodePath.join(path, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
  const manifest = NodePath.join(path, "factory/factory.yaml");
  NodeFS.renameSync(NodePath.join(path, "factory/factory.template.yaml"), manifest);
  NodeFS.writeFileSync(
    manifest,
    NodeFS.readFileSync(manifest, "utf8").replace('"__LOCAL_HOOK__"', () =>
      JSON.stringify(NodePath.join(path, "factory/protected")),
    ),
  );
  if (bug) {
    const file = NodePath.join(path, "src/board.ts");
    const original = NodeFS.readFileSync(file, "utf8");
    const broken = original.replace("sum + issue.points", "sum + issue.points + 1");
    if (broken === original) throw Error("Estimate fixture no longer matches.");
    NodeFS.writeFileSync(file, broken);
  }
  git("init", "-b", "main");
  git("add", "--", ".");
  git(
    "-c",
    "user.name=Mini Linear",
    "-c",
    "user.email=playground@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-m",
    "Seed the Mini Linear playground",
  );
  NodeFS.writeFileSync(NodePath.join(path, ".git", "mini-linear-sandbox"), bug ? "bug" : "clean");
  return path;
}
if (import.meta.main) {
  const path = sandbox({
    bug: process.argv.includes("--bug"),
    fresh: process.argv.includes("--fresh"),
  });
  const { readFactory } = await factoryModule("server/adapters/projects/factory.ts");
  const factory = readFactory(path);
  if (!factory || factory.warning) throw Error(factory?.warning || "No factory found");
  console.log(factory.name + " · " + factory.steps.length + " stages · Add project → " + path);
}
