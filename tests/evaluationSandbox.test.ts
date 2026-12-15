import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  applyEdit,
  sandboxTrial,
  sandboxCatalog,
} from "../server/adapters/evaluationSandbox.ts";
import {
  offlineAvailable,
  offlineCommand,
} from "../server/adapters/evaluationIsolation.ts";
import { git } from "../server/adapters/workspace.ts";
import { noAgent, type Trial } from "../shared/evaluations.ts";

function temp() {
  const path = mkdtempSync(join(tmpdir(), "factory-isolation-"));
  onTestFinished(() => rmSync(path, { recursive: true, force: true }));

  return path;
}

it("only applies an exact unambiguous change and keeps replacement characters literal", () => {
  const edit = (search: string) => JSON.stringify({ search, replace: "$&" });
  expect(applyEdit("abc", edit("b")).source).toBe("a$&c");
  expect(() => applyEdit("aaa", edit("aa"))).toThrow("exactly one");
  expect(() => applyEdit("abc", edit("xyz"))).toThrow("exactly one");
  expect(() => applyEdit("abc", "invalid")).toThrow();
});

it.runIf(offlineAvailable())(
  "denies loopback, project reads and writes, and strips the environment",
  () => {
    const path = temp();
    const file = join(path, "hidden");
    writeFileSync(file, "unmodified");

    const cmd = offlineCommand(path, temp(), process.execPath, [
      "-e",
      `
 const fs=require("node:fs");
 const path=process.argv[1];
 for(const run of [()=>fs.readFileSync(path),()=>fs.writeFileSync(path,"changed")]){
   try{run();console.log("allowed")}catch(e){console.log(e.code)}
 }
 require("node:net").connect(9,"127.0.0.1").on("error",e=>console.log(e.code));
 `,
      file,
    ]);

    expect(Object.keys(cmd.env).sort()).toEqual([
      "ELECTRON_RUN_AS_NODE",
      "HOME",
      "TMPDIR",
    ]);
    expect(
      execFileSync(cmd.program, cmd.args, {
        cwd: cmd.cwd,
        env: cmd.env,
        encoding: "utf8",
        timeout: 5000,
      })
        .trim()
        .split("\n"),
    ).toEqual(["EPERM", "EPERM", "EPERM"]);
    expect(readFileSync(file, "utf8")).toBe("unmodified");
  },
);

it.runIf(offlineAvailable())(
  "scores the pin and withholds answers, the judge rubric and optional instructions from local inference",
  async () => {
    const path = temp();
    git(path, "init", "-b", "main");
    writeFileSync(join(path, "unit.ts"), "export const sample=()=>1");
    writeFileSync(join(path, "AGENTS.md"), "root-marker");
    git(path, "add", ".");
    git(
      path,
      "-c",
      "user.name=Tester",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-m",
      "Pin",
    );

    const task = {
      id: "test",
      title: "Test",
      base: git(path, "rev-parse", "HEAD").trim(),
      prompt: "Fix sample",
      criteria: "rubric-marker",
      examples: {
        file: "unit.ts",
        export: "sample",
        cases: [{ args: ["hidden-input"], expected: 42 }],
      },
    };

    writeFileSync(join(path, "unit.ts"), "dirty-marker");

    const t: Trial = {
      task: "test",
      variant: noAgent,
      repetition: 1,
      reason: "",
      trace: [],
      status: "Queued",
    };

    const policy = { seconds: 30, temperature: 0, agentsFile: false } as const;
    const signal = new AbortController().signal;
    const baseline = await sandboxTrial(path, task, t, policy, noAgent, signal);
    expect(baseline.checks).toEqual([{ passed: false, actual: "1" }]);
    const models = temp();
    const program = join(models, "test-runner");
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    vi.stubEnv("FACTORY_CODE_LLAMA", program);
    vi.stubEnv("FACTORY_CODE_GGUF_DIR", models);
    vi.stubEnv("OLLAMA_MODELS", models);
    writeFileSync(join(models, "a.gguf"), "test");
    writeFileSync(
      program,
      `#!/bin/sh
for arg do path="$arg"; done
while IFS= read -r line; do
 case "$line" in
  *hidden-input*|*42*|*dirty-marker*|*rubric-marker*) exit 12;;
  *root-marker*) echo '{"search":"1","replace":"("}';exit 0;;
 esac
done < "$path"
echo '{"search":"1","replace":"42"}'
`,
      { mode: 0o700 },
    );
    const id = sandboxCatalog()?.models[0].id;

    if (!id) throw Error("Test model undiscovered");
    expect(await sandboxTrial(path, task, t, policy, id, signal)).toMatchObject(
      { status: "Passed", patch: "- 1\n+ 42" },
    );
    expect(
      await sandboxTrial(
        path,
        task,
        t,
        { ...policy, agentsFile: true },
        id,
        signal,
      ),
    ).toMatchObject({ status: "Failed", patch: "- 1\n+ (" });
    expect(readFileSync(join(path, "unit.ts"), "utf8")).toBe("dirty-marker");
    await expect(
      sandboxTrial(path, task, t, policy, "missing", signal),
    ).rejects.toThrow("changed");
  },
);
