import { offlineCommand } from "./evaluationIsolation.ts";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { Schema as S } from "effect";
import { Examples, type ExampleResult } from "../../shared/evaluations.ts";
import { git } from "./workspace.ts";
import { safePath, readText } from "./projects/benchmarks.ts";

// Run only explicitly approved, trusted code. The child has no project imports,
// inherited credentials or working tree. A VM alone is not a security boundary.
const runner = `
import vm from "node:vm";
import { stripTypeScriptTypes } from "node:module";
import { isDeepStrictEqual } from "node:util";
let input="";
for await(const chunk of process.stdin.setEncoding("utf8")) input+=chunk;
try {
  const {source,ts,name,args}=JSON.parse(input);
  const code=ts?stripTypeScriptTypes(source):source;
  const results=[];
  for(const row of args){
    const context=vm.createContext(Object.create(null),{codeGeneration:{strings:false,wasm:false}});
    const module=new vm.SourceTextModule(code,{context});
    await module.link(()=>{throw Error("Choose a standalone module without imports.")});
    await module.evaluate({timeout:500});
    const fn=module.namespace[name];
    if(typeof fn!=="function") throw Error("No exported function named "+name+".");
    const values=vm.runInContext("JSON.parse("+JSON.stringify(JSON.stringify(row))+")",context);
    const value=structuredClone(await fn(...values));
    const text=JSON.stringify(value);
    if(text===undefined || text.length>8192 || !isDeepStrictEqual(JSON.parse(text),value))
      throw Error("Return a JSON value under 8,192 characters.");
    results.push(value);
  }
  process.stdout.write(JSON.stringify({results}));
} catch(e) {
  process.stdout.write(JSON.stringify({error:String(e.message||e).slice(0,400)}));
}
`;

export class ModuleError extends Error {}

const reply = S.fromJsonString(
  S.Union([
    S.Struct({ results: S.Array(S.Json) }),
    S.Struct({ error: S.String }),
  ]),
);

export async function runExamples(
  cwd: string,
  commit: string | undefined,
  examples: Examples,
  signal: AbortSignal,
): Promise<readonly ExampleResult[]> {
  const spec = S.decodeUnknownSync(Examples)(examples);
  signal.throwIfAborted();

  if (commit !== undefined && !/^[0-9a-f]{40}$/i.test(commit))
    throw Error("Expected a pinned commit.");
  let source: string;

  try {
    source = commit
      ? git(cwd, "show", commit + ":" + spec.file)
      : readText(safePath(cwd, ...spec.file.split("/")));
  } catch {
    throw Error(
      "Cannot read " +
        spec.file +
        " at " +
        (commit?.slice(0, 8) ?? "the trial checkout") +
        ". Check the file and commit.",
    );
  }

  return checkSource(source, spec, signal);
}

export async function checkSource(
  source: string,
  spec: Examples,
  signal: AbortSignal,
  isolation?: { project: string; dir: string },
): Promise<readonly ExampleResult[]> {
  if (Buffer.byteLength(source) > 262144)
    throw Error("Choose a module smaller than 256 KiB.");

  const flags = [
    "--permission",
    "--experimental-vm-modules",
    "--max-old-space-size=64",
    "--input-type=module",
    "-e",
    runner,
  ];

  const cmd = isolation
    ? offlineCommand(isolation.project, isolation.dir, process.execPath, flags)
    : {
        program: process.execPath,
        args: flags,
        cwd: tmpdir(),
        env: { ELECTRON_RUN_AS_NODE: "1" },
      };

  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      cmd.program,
      cmd.args,
      {
        cwd: cmd.cwd,
        env: cmd.env,
        timeout: 3500,
        maxBuffer: 160000,
        killSignal: "SIGKILL",
        signal,
        encoding: "utf8",
      },
      (error, stdout) => {
        if (error)
          reject(
            Error(
              error.killed
                ? "Examples exceeded the time limit."
                : "Examples could not run. Check the module and Node runtime.",
            ),
          );
        else resolve(stdout);
      },
    );

    child.stdin?.on("error", () => {
      /* exit handled by execFile */
    });
    child.stdin?.end(
      JSON.stringify({
        source,
        ts: spec.file.endsWith("ts"),
        name: spec.export,
        args: spec.cases.map((c) => c.args),
      }),
    );
  });

  const result = S.decodeUnknownSync(reply)(output);

  if ("error" in result) throw new ModuleError(result.error);

  if (result.results.length !== spec.cases.length)
    throw Error("Incomplete example results.");

  return result.results.map((value, i) => ({
    passed: isDeepStrictEqual(value, spec.cases[i].expected),
    actual: JSON.stringify(value).slice(0, 1000),
  }));
}
