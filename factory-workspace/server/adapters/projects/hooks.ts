import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Schema } from "effect";
import { parse } from "yaml";
import { EditRule, PassRule, type Hook } from "../../../shared/contracts.ts";
import { githubRepo } from "../github.ts";
import { git } from "../workspace.ts";

interface Repository {
  owner: string;
  name: string;
  codeForge?: string;
}

export interface HookSource {
  path: string;
  format: string;
  strict?: boolean;
  repository?: Repository;
  allowDeferred?: boolean;
}

interface Manifest {
  repositories: Repository[];
  codeForges?: string[];
  hooks?: HookSource[];
  workerDefaults: { hooks?: HookSource[] };
  blueprint?: { stages: object };
}

export function attached(project: string, def: Manifest) {
  const [repo] = def.repositories;

  if (
    !repo ||
    def.repositories.length !== 1 ||
    (def.codeForges?.length ?? 0) > 1 ||
    (repo.codeForge ?? def.codeForges?.[0] ?? "github") !== "github"
  )
    return false;

  try {
    return (
      githubRepo(git(project, "remote", "get-url", "origin"))?.toLowerCase() ===
      (repo.owner + "/" + repo.name).toLowerCase()
    );
  } catch {
    return false;
  }
}

const policy = Schema.decodeUnknownSync(
  Schema.Struct({ afterWorker: Schema.Array(EditRule) }),
  { onExcessProperty: "error" },
);

const checks = Schema.decodeUnknownSync(
  Schema.Struct({ afterPass: Schema.Array(PassRule) }),
  { onExcessProperty: "error" },
);

function readHook(project: string, dir: string) {
  let file = project;

  for (const part of [...dir.split(sep), "hooks.yaml"]) {
    file = join(file, part);

    if (lstatSync(file).isSymbolicLink()) throw Error("Hook symlink rejected");
  }

  const stat = lstatSync(file);

  if (!stat.isFile() || stat.size > 262144)
    throw Error("Expected hook file under 256 KiB");

  return readFileSync(file, "utf8");
}

export function hookLoader(
  project: string,
  def: Manifest,
  localRepo: boolean,
  sketchcast: boolean,
) {
  const cache = new Map<HookSource, Hook>();

  function load(source: HookSource, scope: Hook["scope"]): Hook {
    const cached = cache.get(source);

    if (cached) return cached.scope === scope ? cached : { ...cached, scope };
    const { path, repository: ref, format, strict = false } = source;

    if (
      format !== "factory-code" &&
      !(format === "sketchcast" && sketchcast && strict)
    )
      throw Error("Unsupported hook profile or enforcement mode: " + format);

    if (
      !path.trim() ||
      path.includes("\\") ||
      path.includes("\0") ||
      path.split("/").includes("..") ||
      isAbsolute(path) === !!ref ||
      (!ref && source.allowDeferred)
    )
      throw Error("Invalid hook directory: " + path);

    if (ref) {
      const matches = def.repositories.filter(
        (r) =>
          ref.owner === r.owner &&
          ref.name === r.name &&
          (!ref.codeForge ||
            ref.codeForge === (r.codeForge ?? def.codeForges?.[0] ?? "github")),
      );

      if (matches.length !== 1 || !localRepo)
        throw Error(
          "Hook repository must identify the attached checkout: " + path,
        );
    }

    const dir = relative(project, resolve(project, path));

    if (
      isAbsolute(dir) ||
      dir === ".." ||
      dir.startsWith(".." + sep) ||
      dir.split(sep).includes(".git")
    )
      throw Error("Hook directory outside the trusted project: " + path);

    if (
      sketchcast &&
      (!ref ||
        !path.startsWith(".github/factory/hooks/") ||
        path.split("/").some((part) => !part || part === "."))
    )
      throw Error("Expected a repository hook in .github/factory/hooks.");
    let hook: Hook = { path, scope, strict, afterWorker: [], afterPass: [] };

    try {
      const doc: unknown = parse(readHook(project, dir), { maxAliasCount: 20 });

      if (format === "sketchcast") {
        const { afterPass } = checks(doc);

        if (
          !afterPass.length ||
          afterPass.some(
            (rule) =>
              !rule.checks.length ||
              !rule.stages.length ||
              rule.stages.some(
                (key) => !Object.hasOwn(def.blueprint?.stages ?? {}, key),
              ),
          )
        )
          throw Error("Invalid afterPass stage or check");
        hook = { ...hook, afterPass };
      } else {
        const { afterWorker } = policy(doc);

        if (
          !afterWorker.length ||
          afterWorker.some(
            (rule) =>
              !rule.name.trim() ||
              ("protect" in rule ? rule.protect : rule.allowOnly).some(
                (prefix) =>
                  !prefix.trim() ||
                  prefix.startsWith("/") ||
                  prefix.includes("\\") ||
                  prefix
                    .split("/")
                    .some((part) => part === ".." || part === "."),
              ),
          )
        )
          throw Error("Invalid afterWorker path rule");
        hook = { ...hook, afterWorker };
      }
    } catch (error) {
      const diagnostic =
        "Hook " +
        path +
        " failed to load. " +
        (error instanceof Error ? error.message : String(error)).slice(0, 240);

      if (strict) throw Error(diagnostic);
      hook = { ...hook, diagnostic };
    }

    cache.set(source, hook);

    return hook;
  }

  return (worker?: HookSource[]) => [
    ...(worker ?? def.workerDefaults.hooks ?? []).map((source) =>
      load(source, worker ? "worker" : "workerDefaults"),
    ),
    ...(def.hooks ?? []).map((source) => load(source, "factory")),
  ];
}
