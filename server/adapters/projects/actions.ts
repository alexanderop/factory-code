import { join } from "node:path";
import { lstatSync, readFileSync } from "node:fs";
import { Schema as S } from "effect";
import {
  ImportFile,
  issue,
  scriptDefaults,
} from "../../../shared/projectActions.ts";
import { checkFolder } from "./scratch.ts";

const decode = S.decodeSync(S.fromJsonString(ImportFile));

export function readScripts(root: string) {
  checkFolder(root);
  const path = join(root, "t3.json");
  const stat = lstatSync(path, { throwIfNoEntry: false });

  if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024)
    throw Error("Choose a project with a regular t3.json file up to 512 KiB.");
  let file: typeof ImportFile.Type;

  try {
    file = decode(readFileSync(path, "utf8"));
  } catch {
    throw Error(
      "Check t3.json. Expected a scripts array with 1–50 actions, names, commands and valid options.",
    );
  }

  const items = file.scripts.map((script) => ({
    ...scriptDefaults,
    ...script,
    id: crypto.randomUUID(),
  }));

  const problem = issue(items);

  if (problem) throw Error(problem);

  return items;
}
