import { spawn } from "node:child_process";
import {
  accessSync,
  constants,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join, resolve } from "node:path";
import type { Agent } from "../../ports.ts";
import type { Run, Stage } from "../../../shared/contracts.ts";
import { harnessInstructions } from "./harness.ts";
import { attachments } from "./attachments.ts";
import { providerOutput } from "./provider-output.ts";

const sample = resolve(import.meta.dirname, "../../../example");

export function available(name: string) {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => {
    try {
      accessSync(join(dir, name), constants.X_OK);

      return true;
    } catch {
      return false;
    }
  });
}

function command(
  cwd: string,
  program: string,
  args: string[],
  input: string,
  signal: AbortSignal,
  progress?: (text: string) => void,
) {
  return new Promise<string>((ok, fail) => {
    const child = spawn(program, args, {
      cwd,
      signal,
      timeout: 600000,
      stdio: "pipe",
    });

    let out = "",
      err = "";

    const stream = progress ? providerOutput(progress) : null;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (s: string) => {
      if (signal.aborted) return;

      if (stream) stream.write(s);
      else out = (out + s).slice(-60000);
    });
    child.stderr.on("data", (s) => {
      err = (err + s).slice(-4000);
    });
    child.on("error", fail);
    child.on("close", (code) => {
      if (signal.aborted) return fail(Error("Stopped"));
      const result = stream?.finish();

      if (result?.error) return fail(Error(result.error));

      if (code !== 0)
        return fail(
          Error(
            (err || out || program + " exited with " + code)
              .trim()
              .slice(-1800),
          ),
        );
      const text = result?.text ?? out;

      if (!text.trim())
        return fail(Error("No final report received from " + program));
      ok(text.trim());
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

const regression = `
test('ignores a repeated submission', () => {
  const todo = { id: 1, title: 'Get milk' }
  assert.deepEqual(addTodo([todo], todo), [todo])
})
`;

// A fixed, offline exercise. Never execute an imported project's scripts as a demo.
export async function demo(run: Run, step: Stage, signal: AbortSignal) {
  const source = "src/todos.mjs",
    tests = "src/todos.test.mjs";

  const original = readFileSync(join(sample, source), "utf8"),
    before = readFileSync(join(sample, tests), "utf8");

  const fixed = original.replace(
    "  return",
    "  if (list.some(item => item.id === todo.id)) return list\n  return",
  );

  const file = (path: string) => join(run.cwd, path);

  const check = (path: string, text: string) => {
    if (
      realpathSync(file(path)) !== realpathSync(run.cwd) + "/" + path ||
      readFileSync(file(path), "utf8") !== text
    )
      throw Error(
        "Example files changed. Start a new demo from a clean example.",
      );
  };

  if (step.id === "reproduce") {
    check(source, original);
    check(tests, before);

    const count = await command(
      run.cwd,
      process.execPath,
      ["--input-type=module"],
      original + "\nconsole.log(addTodo([{id:1}], {id:1}).length)",
      signal,
    );

    if (count !== "2") throw Error("Could not reproduce the duplicate.");

    return "Confirmed the bug. Submitting the same ID twice inserts two rows. addTodo appends every item without checking its ID.";
  }

  if (step.id === "fix") {
    check(source, original);
    check(tests, before);
    writeFileSync(file(source), fixed);
    writeFileSync(file(tests), before + regression);

    return "Added an ID check before inserting a todo and a regression test for repeated submissions.";
  }

  check(source, fixed);
  check(tests, before + regression);

  if (step.id === "review")
    return "Both changes match the expected patch. Todos with the same title and different IDs are still allowed.";

  if (step.id !== "verify") throw Error("Unsupported example stage");

  const output = await command(
    run.cwd,
    process.execPath,
    ["--test", tests],
    "",
    signal,
  );

  return "All 3 tests passed.\n\n" + output;
}

export const agent: Agent = async (
  run,
  worker,
  instruction,
  signal,
  progress,
  target,
) => {
  const provider = run.provider === "factory" ? worker.provider : run.provider;
  const model = run.provider === "factory" ? worker.model : run.model;

  const context = run.entries
    .filter((e) => ["request", "result", "answer", "route"].includes(e.kind))
    .map((e) => [e.stage, e.kind, e.text].join(" · "))
    .join("\n");

  const guidance = harnessInstructions(provider, run.design);

  const input = [
    ...(run.instructions ? [run.instructions] : []),
    worker.body,
    "Conversation and prior handoffs:",
    context.slice(-30000),
    "Current task:",
    instruction,
  ].join("\n\n");

  const flags = model ? ["--model", model] : [];
  const tools = attachments(run.cwd, progress, target, run.design ?? "project");

  try {
    if (provider === "claude-code")
      return await command(
        run.cwd,
        "claude",
        [
          "-p",
          "--append-system-prompt",
          guidance,
          "--permission-mode",
          ...(run.design
            ? [
                "default",
                "--disallowedTools",
                "Edit",
                "Write",
                "Bash",
                "NotebookEdit",
              ]
            : ["acceptEdits"]),
          "--output-format",
          "stream-json",
          "--verbose",
          "--no-session-persistence",
          ...tools.claude,
          ...flags,
        ],
        input,
        signal,
        progress,
      );

    if (provider === "codex")
      return await command(
        run.cwd,
        "codex",
        [
          "exec",
          "--json",
          "--ephemeral",
          ...tools.codex,
          "-c",
          "developer_instructions=" + JSON.stringify(guidance),
          "--sandbox",
          run.design ? "read-only" : "workspace-write",
          "--color",
          "never",
          ...flags,
          "-",
        ],
        input,
        signal,
        progress,
      );
    throw Error("Unsupported provider.");
  } finally {
    tools.close();
  }
};

export function installed() {
  return [
    ...(available("codex") ? ["codex"] : []),
    ...(available("claude") ? ["claude-code"] : []),
  ];
}
