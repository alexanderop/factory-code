import { execFileSync } from "node:child_process";
import {
  cpSync,
  readFileSync,
  rmSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";

if (process.platform !== "darwin")
  throw Error("Build the macOS installer on a Mac.");

const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const require = createRequire(import.meta.url);
const template = resolve(require("electron"), "../../..");
const output = resolve("release");
const stage = mkdtempSync(join(tmpdir(), "factory-code-package-"));
const app = join(stage, "Factory Code.app");
const resources = join(app, "Contents", "Resources");
const root = join(resources, "app");

const command = (file, args, cwd = stage) =>
  execFileSync(file, args, { cwd, stdio: "inherit" });

try {
  mkdirSync(output, { recursive: true });
  command("ditto", [template, app]);
  rmSync(join(resources, "default_app.asar"));
  mkdirSync(root);

  for (const file of [
    "dist",
    "server",
    "shared",
    "desktop.cjs",
    "preload.cjs",
    "theme-discovery.cjs",
    "package.json",
    "pnpm-workspace.yaml",
    "pnpm-lock.yaml",
    "example",
    "starter",
    "pstack",
    "vendor",
    "skills",
    "tools/pty-install.cjs",
  ]) {
    cpSync(file, join(root, file), {
      recursive: true,
      filter: (path) =>
        !path
          .split("/")
          .some((part) => [".git", "node_modules", ".env"].includes(part)),
    });
  }

  command(
    "pnpm",
    ["install", "--prod", "--offline", "--ignore-scripts", "--frozen-lockfile"],
    root,
  );
  command(process.execPath, ["tools/pty-install.cjs"], root);
  cpSync(process.execPath, join(resources, "node"));
  const info = join(app, "Contents", "Info.plist");

  for (const [key, value] of Object.entries({
    CFBundleDisplayName: "Factory Code",
    CFBundleName: "Factory Code",
    CFBundleIdentifier: "dev.factorycode.desktop",
    CFBundleVersion: version,
    CFBundleShortVersionString: version,
  })) {
    command("plutil", ["-replace", key, "-string", value, info]);
  }

  const identity = process.env.FACTORY_CODE_SIGN_IDENTITY || "-";
  command("codesign", ["--force", "--deep", "--sign", identity, app]);
  command("codesign", ["--verify", "--deep", app]);
  symlinkSync("/Applications", join(stage, "Applications"));

  const file = join(
    output,
    "Factory-Code-" + version + "-" + process.arch + ".dmg",
  );

  command("hdiutil", [
    "create",
    "-volname",
    "Factory Code",
    "-srcfolder",
    stage,
    "-format",
    "UDZO",
    "-ov",
    file,
  ]);
  command("hdiutil", ["verify", file]);
  console.log(file);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
