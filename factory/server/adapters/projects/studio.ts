import { randomUUID } from "node:crypto";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  renameSync,
  statSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { readFactory, revision } from "./factory.ts";
import type { Action } from "../../../shared/contracts.ts";

const starterRoot = resolve(import.meta.dirname, "../../../starter");

const pstackRoot = resolve(import.meta.dirname, "../../../pstack");

const bundled = readFactory(pstackRoot)!;

export const pstack = {
  ...bundled,
  builtIn: { id: "pstack" as const, revision: revision(bundled) },
  path: "pstack/factory.yaml",
};

export const starter = {
  ...readFactory(starterRoot)!,
  path: "factory/factory.yaml",
};

export function inspectTarget(root: string) {
  const dir = lstatSync(root, { throwIfNoEntry: false });

  if (dir && !dir.isDirectory())
    throw Error("Factory root must be a regular directory.");
  const factory = readFactory(root);

  if (!factory && lstatSync(join(root, "factory"), { throwIfNoEntry: false }))
    throw Error(
      "The factory folder already exists. Move it or add a valid factory.yaml before creating a factory.",
    );

  return {
    factory: factory ?? starter,
    revision: factory ? revision(factory) : "new",
  };
}

export function validateDraft(root: string, base: string, source: string) {
  if (Buffer.byteLength(source) > 262144)
    throw Error("Keep factory.yaml under 256 KiB.");
  const current = inspectTarget(root);

  if (current.revision !== (base === "new-pstack" ? "new" : base))
    throw Error(
      "The factory changed on disk. Copy your edits, then reset the draft to load the latest version.",
    );
  const template = base === "new-pstack" ? pstackRoot : starterRoot;

  const candidate = readFactory(
    current.revision === "new" ? template : root,
    source,
  );

  if (!candidate) throw Error("Missing factory.yaml.");

  if (candidate.warning && candidate.warning !== current.factory.warning)
    throw Error(candidate.warning);

  return current.factory;
}

// Only the app's review/save action can install a draft. The agent has no save tool.
export function editFactory(
  root: string,
  draft: Pick<
    Extract<Action, { _tag: "FactoryEdit" }>,
    "revision" | "source" | "save"
  >,
) {
  const current = validateDraft(root, draft.revision, draft.source);

  if (!draft.save) return;
  const creating = draft.revision === "new" || draft.revision === "new-pstack";

  if (creating) mkdirSync(root, { recursive: true, mode: 0o700 });
  const path = join(root, creating ? "factory" : current.path);
  const temp = path + "." + randomUUID() + ".tmp";

  try {
    if (creating) {
      cpSync(draft.revision === "new-pstack" ? pstackRoot : starterRoot, temp, {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
      writeFileSync(join(temp, "factory.yaml"), draft.source);
      readFactory(temp);
    } else {
      writeFileSync(temp, draft.source, {
        flag: "wx",
        mode: statSync(path).mode & 0o777,
      });
    }

    if (inspectTarget(root).revision !== (creating ? "new" : draft.revision))
      throw Error("File changed before save. Reload the draft.");
    renameSync(temp, path);
  } finally {
    rmSync(temp, { recursive: creating, force: true });
  }
}
