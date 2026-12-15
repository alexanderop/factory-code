import { execFile } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Schema as S } from "effect";
import {
  noAgent,
  type SandboxCatalog,
  type OfflinePolicy,
  type Trial,
  type BenchmarkTask,
} from "../../shared/evaluations.ts";
import { hash, readText } from "./projects/benchmarks.ts";
import { gitWith } from "./workspace.ts";
import { offlineAvailable, offlineCommand } from "./evaluationIsolation.ts";
import { checkSource, ModuleError } from "./evaluationExamples.ts";

const manifest = S.fromJsonString(
  S.Struct({
    layers: S.Array(S.Struct({ mediaType: S.String, digest: S.String })),
  }),
);

const edit = S.fromJsonString(
  S.Struct({ search: S.NonEmptyString, replace: S.String }),
);

const grammar = JSON.stringify({
  type: "object",
  properties: { search: { type: "string" }, replace: { type: "string" } },
  required: ["search", "replace"],
  additionalProperties: false,
});

function localProgram() {
  return [
    process.env.FACTORY_CODE_LLAMA,
    "/opt/homebrew/bin/llama-completion",
    "/usr/local/bin/llama-completion",
  ].find((p) => p?.startsWith("/") && existsSync(p));
}

function models() {
  const found: { id: string; name: string; path: string }[] = [];

  const root =
    process.env.OLLAMA_MODELS || join(homedir(), ".ollama", "models");

  const library = join(root, "manifests", "registry.ollama.ai", "library");

  function add(name: string, path: string) {
    const info = lstatSync(path, { throwIfNoEntry: false });

    if (
      !info?.isFile() ||
      name === noAgent ||
      name.length > 150 ||
      !name.trim() ||
      found.some((x) => x.name === name)
    )
      return;
    found.push({
      id: hash(JSON.stringify([name, path, info.size, info.mtimeMs])),
      name,
      path,
    });
  }

  if (existsSync(library)) {
    for (const entry of readdirSync(library, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const folder = join(library, entry.name);

      for (const tag of readdirSync(folder, { withFileTypes: true })) {
        if (!tag.isFile()) continue;

        try {
          const doc = S.decodeUnknownSync(manifest)(
            readText(join(folder, tag.name)),
          );

          const blob = doc.layers.find(
            (l) => l.mediaType === "application/vnd.ollama.image.model",
          )?.digest;

          if (blob && /^sha256:[a-f0-9]{64}$/.test(blob))
            add(
              entry.name + ":" + tag.name,
              join(root, "blobs", blob.replace(":", "-")),
            );
        } catch {
          /* Ignore incomplete downloads. */
        }
      }
    }
  }

  const folder = process.env.FACTORY_CODE_GGUF_DIR;

  if (folder?.startsWith("/") && existsSync(folder))
    for (const file of readdirSync(folder))
      if (file.endsWith(".gguf"))
        add(basename(file, ".gguf"), join(folder, file));

  return found;
}

export function sandboxCatalog(): SandboxCatalog | undefined {
  if (!offlineAvailable()) return undefined;

  if (!localProgram())
    return {
      problem:
        "Install llama-completion to compare local models. You can still choose No agent.",
      models: [],
    };

  try {
    return {
      problem: "",
      models: models().map(({ name, id }) => ({ id, name })),
    };
  } catch {
    return { problem: "Unable to read local model folders.", models: [] };
  }
}

export function applyEdit(source: string, answer: string) {
  const change = S.decodeUnknownSync(edit)(
    answer
      .trim()
      .replace(/\s*\[end of text\]$/, "")
      .trim(),
  );

  const at = source.indexOf(change.search);

  if (at < 0 || source.lastIndexOf(change.search) !== at)
    throw Error(
      "Model edit must match exactly one snippet in the pinned file.",
    );

  return {
    source:
      source.slice(0, at) +
      change.replace +
      source.slice(at + change.search.length),
    patch:
      "- " +
      change.search.replaceAll("\n", "\n- ") +
      "\n+ " +
      change.replace.replaceAll("\n", "\n+ "),
  };
}

function pinned(project: string, commit: string, file: string) {
  if (!/^[a-f0-9]{40}$/i.test(commit)) throw Error("Invalid starting commit.");

  const data = gitWith(
    project,
    { GIT_NO_LAZY_FETCH: "1" },
    "cat-file",
    "blob",
    commit + ":" + file,
  );

  if (Buffer.byteLength(data) > 262144)
    throw Error("Choose a module under 256 KiB.");

  return data;
}

async function generate(
  project: string,
  model: string,
  prompt: string,
  policy: OfflinePolicy,
  repetition: number,
  signal: AbortSignal,
) {
  const exe = localProgram();

  if (!exe) throw Error("llama-completion is unavailable.");
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "factory-model-")));

  try {
    const path = join(dir, "input");
    writeFileSync(path, prompt, { mode: 0o600 });

    const cmd = offlineCommand(
      project,
      dir,
      exe,
      [
        "-m",
        model,
        "--offline",
        "--single-turn",
        "--simple-io",
        "--no-display-prompt",
        "--no-escape",
        "--no-warmup",
        "--reasoning",
        "off",
        "--color",
        "off",
        "--temp",
        String(policy.temperature),
        "--seed",
        String(1000 + repetition),
        "-c",
        "8192",
        "-n",
        "1536",
        "--json-schema",
        grammar,
        "-f",
        path,
      ],
      model,
    );

    return await new Promise<string>((resolve, reject) => {
      const child = execFile(
        cmd.program,
        cmd.args,
        {
          cwd: cmd.cwd,
          env: cmd.env,
          signal,
          timeout: policy.seconds * 1000,
          maxBuffer: 524288,
          encoding: "utf8",
          killSignal: "SIGKILL",
        },
        (error, out) =>
          error
            ? reject(
                Error(
                  error.killed
                    ? "Local model timed out."
                    : "Sandbox or local inference failed. Check llama-completion and model compatibility.",
                ),
              )
            : resolve(out),
      );

      child.stdin?.end();
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function sandboxTrial(
  project: string,
  task: BenchmarkTask,
  t: Trial,
  policy: OfflinePolicy,
  modelId: string,
  signal: AbortSignal,
): Promise<Trial> {
  signal.throwIfAborted();

  if (!offlineAvailable() || !task.examples)
    throw Error("Offline sandbox unavailable or examples missing.");
  const started = Date.now();
  const spec = task.examples;

  if (
    /(^|\/)(?:benchmarks|scorers|skills|\.git|\.agents|\.claude|\.codex)(\/|$)/i.test(
      spec.file,
    )
  )
    throw Error(
      "Select application code outside benchmark and instruction folders.",
    );
  const original = pinned(project, task.base, spec.file);
  let source = original;
  let patch = "";

  const trace = [
    "Offline sandbox · network denied · no tools or skills",
    task.base + " · " + spec.file,
  ];

  if (modelId !== noAgent) {
    const model = models().find((m) => m.id === modelId);

    if (!model)
      throw Error("Local model changed. Refresh and review the selection.");
    let instructions = "";

    if (policy.agentsFile) {
      const present = gitWith(
        project,
        { GIT_NO_LAZY_FETCH: "1" },
        "ls-tree",
        "--name-only",
        task.base,
        "--",
        "AGENTS.md",
      );

      if (present.trim() === "AGENTS.md")
        instructions = pinned(project, task.base, "AGENTS.md");
    }

    const prompt = [
      "Modify one file to satisfy the request. Return only JSON containing search and replace. Use exact source text in search, unique in the file. Keep the edit as small as possible. Preserve formatting and unrelated code.",
      instructions && "AGENTS.md\n" + instructions,
      "Request\n" + task.prompt,
      "File: " + spec.file + "\n" + original,
      "/no_think",
    ]
      .filter(Boolean)
      .join("\n\n");

    if (Buffer.byteLength(prompt) > 20000)
      throw Error(
        "Source and request exceed the offline prompt limit of 20 KB.",
      );
    trace.push(
      model.name +
        " · " +
        model.id.slice(0, 10) +
        " · seed " +
        (1000 + t.repetition),
      instructions
        ? "Root AGENTS.md included"
        : policy.agentsFile
          ? "No root AGENTS.md at this commit"
          : "AGENTS.md excluded",
    );

    const answer = await generate(
      project,
      model.path,
      prompt,
      policy,
      t.repetition,
      signal,
    );

    try {
      ({ source, patch } = applyEdit(original, answer));
    } catch {
      return {
        ...t,
        trace: [
          ...trace,
          "Rejected response (first 2,000 characters)\n" +
            answer.slice(0, 2000),
        ],
        status: "Failed",
        reason:
          "The model did not return one valid edit matching a unique snippet.",
        cost: 0,
        judgeCost: 0,
        seconds: (Date.now() - started) / 1000,
      };
    }
  } else trace.push("No agent · unchanged starting file");
  signal.throwIfAborted();
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "factory-verify-")));

  try {
    const checks = await checkSource(source, spec, signal, { project, dir });
    const passed = checks.filter((c) => c.passed).length;

    return {
      ...t,
      checks,
      patch,
      trace,
      status: passed === checks.length ? "Passed" : "Failed",
      reason: passed + " of " + checks.length + " hidden examples matched.",
      cost: 0,
      judgeCost: 0,
      seconds: (Date.now() - started) / 1000,
    };
  } catch (error) {
    if (!patch || !(error instanceof ModuleError)) throw error;
    // A bad starting module is a setup problem. A broken submission must count.
    await checkSource(original, spec, signal, { project, dir });

    return {
      ...t,
      patch,
      trace,
      status: "Failed",
      reason: "Edited module failed verification: " + error.message,
      cost: 0,
      judgeCost: 0,
      seconds: (Date.now() - started) / 1000,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
