import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { Defaults, Preferences, Project } from "../src/contracts.ts";
import { readFactory, revision } from "./factory.ts";
import { explain } from "./workspace.ts";

function directory(root: string) {
  const stat = lstatSync(root, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory())
    throw Error("The global folder must be a regular directory.");
}
function instructions(root: string) {
  const path = join(root, "CLAUDE.md");
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return "";
  if (!info.isFile() || info.size > 65536)
    throw Error("CLAUDE.md must be a regular file up to 64 KiB.");
  return readFileSync(path, "utf8");
}
function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function readDefaults(home: string, prefs: Preferences): Defaults {
  const root = join(home, "global");
  let problem = "",
    textProblem = "",
    text = "",
    factory = null;
  try {
    directory(root);
    factory = readFactory(root);
  } catch (e) {
    problem = explain(e);
  }
  try {
    directory(root);
    text = instructions(root);
  } catch (e) {
    textProblem = explain(e);
  }
  const factoryRevision = revision(factory);
  return {
    ...prefs,
    root,
    factory,
    factoryRevision,
    problem,
    text,
    textProblem,
    revision: digest([
      prefs.mode,
      prefs.enabled,
      text,
      textProblem,
      factoryRevision,
      problem,
    ]),
  };
}
export function createGlobal(current: Defaults) {
  const { root } = current;
  directory(root);
  if (current.factory || current.problem)
    throw Error(current.problem || "Global factory already exists.");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const dest = join(root, "factory");
  if (lstatSync(dest, { throwIfNoEntry: false }))
    throw Error(
      "The global factory directory already exists. Check its contents.",
    );
  const temp = join(root, randomUUID());
  try {
    cpSync(resolve(import.meta.dirname, "../starter"), temp, {
      recursive: true,
    });
    readFactory(temp);
    renameSync(temp, dest);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
export function writeInstructions(current: Defaults, text: string) {
  if (text === current.text) return;
  if (current.textProblem) throw Error(current.textProblem);
  if (Buffer.byteLength(text) > 65536)
    throw Error("Keep CLAUDE.md under 64 KiB.");
  directory(current.root);
  mkdirSync(current.root, { recursive: true, mode: 0o700 });
  const path = join(current.root, "CLAUDE.md");
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
    if (instructions(current.root) !== current.text)
      throw Error("CLAUDE.md changed on disk. Reload defaults.");
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

// Keep the local definition in SQLite. Inheritance is resolved for display and
// checked again against the filesystem before creating a worktree.
export function effective(local: Project, defaults: Defaults) {
  const inherited =
    defaults.mode === "all" ||
    (defaults.mode === "fallback" && !local.factory && !local.problem);
  const factory = inherited ? defaults.factory : local.factory;
  let problem = inherited && local.branch !== "Preview" ? "" : local.problem;
  if (inherited && !factory)
    problem ||=
      defaults.problem || "Global factory missing. Check Global defaults.";
  let projectText = "";
  try {
    projectText = instructions(local.path).trim();
  } catch (e) {
    problem ||= explain(e);
  }
  const globalText = defaults.enabled ? defaults.text.trim() : "";
  if (defaults.enabled)
    problem ||=
      defaults.textProblem ||
      (!globalText ? "Global CLAUDE.md is empty. Check Global defaults." : "");
  const instructionSource = [globalText && "Global", projectText && "Project"]
    .filter(Boolean)
    .join(" + ");
  const text = [
    globalText && "Global CLAUDE.md\n" + globalText,
    projectText &&
      "Project CLAUDE.md (takes precedence over global preferences)\n" +
        projectText,
  ]
    .filter(Boolean)
    .join("\n\n");
  const factoryRevision = inherited ? defaults.factoryRevision : local.revision;
  const project: Project = {
    ...local,
    inherited,
    factory,
    factoryRevision,
    problem,
    instructionSource,
    revision:
      inherited || text
        ? digest([factoryRevision, inherited, text])
        : local.revision,
  };
  return { project, instructions: text };
}
