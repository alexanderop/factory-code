import { parseSkill } from "./skill.ts";
import { existsSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join, resolve, relative, sep } from "node:path";
import { createHash } from "node:crypto";
import { Schema } from "effect";
import { Dispatch, EnvironmentPolicy } from "../src/contracts.ts";
import { parse } from "yaml";
import { Ajv2020 } from "ajv/dist/2020.js";
import formats from "ajv-formats";
import {
  label,
  type Factory,
  type Edge,
  type Stage,
  type Worker,
} from "../src/contracts.ts";

const schemas = resolve(
  import.meta.dirname,
  "../vendor/open-factory-spec/schemas",
);
const ajv = new Ajv2020({ strict: false });
formats(ajv);
for (const name of readdirSync(schemas).filter((n) => n.endsWith(".json")))
  ajv.addSchema(JSON.parse(readFileSync(join(schemas, name), "utf8")), name);

interface Options {
  harness?: {
    type?: string;
    model?: string;
    auth?: unknown;
    reasoningLevel?: string;
  };
  runner?: string;
  model?: unknown;
  secrets?: unknown[];
  mcpServers?: unknown;
  networkPolicy?: unknown;
}
type Routes = string | { stage: string; when: string }[];
interface Definition extends Options {
  name: string;
  repositories: unknown[];
  "x-factory-code"?: unknown;
  workerDefaults: Options;
  cloudProviders?: unknown;
  blueprint?: {
    worker: string;
    start: { to: Routes };
    stages: Record<
      string,
      {
        worker: string;
        displayName?: string;
        prompt?: string | { file: string };
        inputs?: string;
        outputs?: string;
        to: Routes;
        gates?: Record<
          string,
          { prompt: string; outputs: string; when?: string }
        >;
      }
    >;
  };
}
function check<T>(file: string, kind: string, source: string) {
  const data: unknown = parse(source, { uniqueKeys: true, maxAliasCount: 20 });
  if (!ajv.validate<T>(kind + ".schema.json", data))
    throw Error(file + " · " + ajv.errorsText(ajv.errors));
  return data;
}
function routes(to: Routes): Edge[] {
  return typeof to === "string"
    ? [{ to, when: "" }]
    : to.map((e) => ({ to: e.stage, when: e.when }));
}
export function readFactory(project: string, draft?: string): Factory | null {
  const paths = [
    "factory.yaml",
    "factory/factory.yaml",
    ".factory/factory.yaml",
    ".github/factory/factory.yaml",
  ].filter((p) => existsSync(join(project, p)));
  if (paths.length > 1)
    throw Error("Multiple factory roots found. Keep just one factory.yaml.");
  if (!paths.length) return null;
  const path = paths[0],
    root = resolve(project, path, "..");
  function safe(file: string) {
    const absolute = resolve(root, file);
    const rel = relative(project, absolute);
    if (!absolute.startsWith(root + sep) || rel.startsWith(".." + sep))
      throw Error("Path outside factory: " + file);
    let current = project;
    for (const part of rel.split(sep)) {
      current = join(current, part);
      if (lstatSync(current).isSymbolicLink())
        throw Error("Factory symlink rejected: " + file);
    }
    return absolute;
  }
  function read(file: string) {
    const p = safe(file),
      info = lstatSync(p);
    if (!info.isFile() || info.size > 262144)
      throw Error("Expected a text file under 256 KiB: " + file);
    return readFileSync(p, "utf8");
  }
  const source = draft ?? read("factory.yaml");
  const def = check<Definition>(path, "factory", source);
  const bp = def.blueprint;
  const warnings = new Set<string>();
  if (Object.hasOwn(def, "x-sketchcast"))
    warnings.add(
      "Sketchcast commands and playbooks require the Sketchcast runner. Preview the standard routes in Studio.",
    );
  if (def.repositories.length > 1)
    warnings.add("Multi-repository checkout is unsupported.");
  else if (def.repositories.length)
    warnings.add("This runner cannot provision a declared repository.");
  const extension = Schema.decodeUnknownSync(
    Schema.Struct({
      environments: Schema.optionalKey(EnvironmentPolicy),
      github: Schema.optionalKey(Dispatch),
    }),
  )(def["x-factory-code"] ?? {});
  const dispatch = extension.github;
  if (
    dispatch &&
    (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}\.ya?ml$/.test(dispatch.workflow) ||
      !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(dispatch.input))
  )
    throw Error("Choose a workflow filename and a task input key.");
  const policy = extension.environments;
  if (
    policy &&
    [...(policy.allow ?? []), policy.recommend ?? "local"].some(
      (key) => !key.trim() || key.length > 50,
    )
  )
    throw Error("Invalid environment name.");
  if (def.cloudProviders) warnings.add("Cloud credentials are unsupported.");
  function restrictions(opts: Options) {
    if (
      opts.networkPolicy ||
      opts.secrets?.length ||
      opts.mcpServers ||
      opts.harness?.auth
    )
      warnings.add(
        "Cannot enforce this network, secret, MCP or authentication configuration.",
      );
    if (opts.model || opts.harness?.reasoningLevel)
      warnings.add(
        "Use an explicit harness type and model without a reasoning override.",
      );
    if (opts.runner) {
      if (!/^[A-Za-z0-9._-]+$/.test(opts.runner))
        throw Error("Invalid runner name");
      const f = "runners/" + opts.runner + ".yaml";
      const runner = check<{
        platform: { os: string; arch: string; linux?: unknown; mac?: unknown };
        capabilities?: { computerUse?: boolean };
        setupCommands?: string[];
        instanceShape?: unknown;
      }>(f, "runner", read(f));
      const os = process.platform === "darwin" ? "macos" : process.platform;
      const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
      if (
        opts.runner !== "local" ||
        runner.platform.os !== os ||
        runner.platform.arch !== arch ||
        runner.platform.linux ||
        runner.instanceShape ||
        runner.platform.mac ||
        runner.capabilities?.computerUse
      )
        warnings.add("The requested runner cannot be provided on this host.");
      if (runner.setupCommands?.length)
        warnings.add(
          "Runner setup commands are disabled. Prepare a local runner without setupCommands.",
        );
    }
  }
  restrictions(def);
  restrictions(def.workerDefaults);
  // Keep skill instructions scoped to their owner. A worker-local skill
  // shadows a shared skill with the same name.
  function skills(folder: string) {
    const found = new Map<string, string>();
    if (!existsSync(join(root, folder))) return found;
    for (const entry of readdirSync(safe(folder), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = folder + "/" + entry.name + "/SKILL.md";
      if (!existsSync(join(root, file))) continue;
      const skill = parseSkill(read(file), entry.name, file);
      found.set(entry.name, skill.summary + "\n" + skill.instructions);
    }
    return found;
  }
  const shared = skills("skills");
  const workers: Worker[] = [];
  for (const dir of readdirSync(safe("workers"), { withFileTypes: true })) {
    if (!dir.isDirectory() && !dir.isSymbolicLink()) continue;
    const file = "workers/" + dir.name + "/worker.md";
    const md = read(file).replaceAll("\r\n", "\n");
    const match = /^---\n([\s\S]*?)^---(?:\n|$)([\s\S]*)/m.exec(md);
    if (!match || match.index !== 0)
      throw Error("Invalid worker frontmatter: " + file);
    const opts = check<
      Options & {
        workerRole?: string;
        spawnableBy?: string[];
        requiredRepos?: string[];
      }
    >(file, "worker", match[1].trim() || "{}");
    if (bp && opts.spawnableBy)
      throw Error("spawnableBy conflicts with blueprint in " + file);
    if (opts.requiredRepos?.length)
      throw Error("Worker needs an additional repository: " + file);
    restrictions(opts);
    const provider =
      opts.harness?.type ?? def.workerDefaults.harness?.type ?? "";
    if (!["claude-code", "codex"].includes(provider))
      warnings.add("Unsupported harness: " + provider);
    const assigned = new Map([
      ...shared,
      ...skills("workers/" + dir.name + "/skills"),
    ]);
    const body = [match[2].trim(), ...assigned.values()].join("\n\n");
    if (body.length > 100000)
      throw Error("Combined worker and skills exceed 100,000 characters.");
    workers.push({
      id: dir.name,
      role: opts.workerRole ?? "custom",
      body,
      provider,
      model: opts.harness?.model ?? def.workerDefaults.harness?.model ?? "",
    });
  }
  const leaders = workers.filter((w) => w.role === "foreman");
  if (leaders.length !== 1 || (bp && bp.worker !== leaders[0].id))
    throw Error("Expected one foreman matching blueprint.worker.");
  const common = {
    name: def.name,
    path,
    source,
    workers,
    ...(policy ? { environments: policy } : {}),
    ...(dispatch ? { dispatch } : {}),
  };
  if (!bp)
    return {
      ...common,
      warning: "A blueprint is required for local factory execution.",
      start: [],
      steps: [],
    };
  const steps: Stage[] = Object.entries(bp.stages).map(([id, s]) => {
    if (
      ["start", "end", "foreman"].includes(id) ||
      id.includes("/") ||
      !id.trim()
    )
      throw Error("Reserved stage: " + id);
    if (!workers.some((w) => w.id === s.worker))
      throw Error("Unknown worker: " + s.worker);
    if (!s.prompt)
      throw Error("Nested scopes are unsupported in the local runner.");
    const gates = Object.values(s.gates ?? {});
    const gate = gates[0];
    if (
      gates.length > 1 ||
      (gate && !/approv/i.test(gate.outputs)) ||
      (gate?.when && gate.when !== "Manual review requested")
    )
      warnings.add("Only one approval gate per stage is supported.");
    return {
      id,
      label: s.displayName || label(id),
      worker: s.worker,
      prompt: typeof s.prompt === "string" ? s.prompt : read(s.prompt.file),
      inputs: s.inputs ?? "",
      outputs: s.outputs ?? "",
      edges: routes(s.to),
      gate: gate
        ? {
            name: Object.keys(s.gates!)[0],
            question: gate.prompt,
            answers: gate.outputs,
            condition: gate.when ?? "",
          }
        : null,
    };
  });
  const start = routes(bp.start.to);
  for (const edge of [...start, ...steps.flatMap((s) => s.edges)])
    if (edge.to !== "end" && !steps.some((s) => s.id === edge.to))
      throw Error("Unknown stage: " + edge.to);
  if (start.some((e) => e.to === "end")) throw Error("Cannot start at end.");
  const reachable = new Set(start.map((e) => e.to));
  for (const id of reachable)
    steps.find((s) => s.id === id)?.edges.forEach((e) => reachable.add(e.to));
  if (!reachable.has("end")) throw Error("No path from start to end.");
  return { ...common, start, steps, warning: [...warnings].join(" ") };
}
export function chatFactory(provider: string): Factory {
  return {
    name: "Direct thread",
    path: "",
    source: "",
    warning: "",
    workers: [
      {
        id: "agent",
        role: "foreman",
        body: "Help with the user's request in this workspace.",
        provider,
        model: "",
      },
    ],
    start: [{ to: "chat", when: "" }],
    steps: [
      {
        id: "chat",
        label: "Agent",
        worker: "agent",
        prompt: "Answer the latest request.",
        inputs: "",
        outputs: "",
        gate: null,
        edges: [{ to: "end", when: "" }],
      },
    ],
  };
}
export function revision(factory: Factory | null) {
  return createHash("sha256").update(JSON.stringify(factory)).digest("hex");
}
