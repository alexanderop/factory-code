import * as NodeEvents from "node:events";
import * as NodeReadline from "node:readline";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { local, root, sandbox, workspace } from "./sandbox.mjs";

const t3 = process.argv.includes("--t3");
const test = process.argv.includes("--test");
NodeFS.mkdirSync(local, { recursive: true });
const home = test
  ? NodeFS.mkdtempSync(NodePath.join(local, "test-"))
  : NodePath.join(local, t3 ? "t3-demo" : "demo");
if (test) process.env.MINI_LINEAR_DELAY ??= "25";
const base = test ? home : local;
const bin = NodePath.join(home, "bin");
NodeFS.mkdirSync(bin, { recursive: true });
const project = sandbox({ base }),
  broken = sandbox({ bug: true, base });
for (const cmd of ["codex", "claude"]) {
  const file = NodePath.join(bin, cmd);
  NodeFS.writeFileSync(file, '#!/bin/sh\nexec node "$MINI_LINEAR_WORKER" "$@"\n', {
    mode: 0o755,
  });
}
const env = {
  ...process.env,
  PATH: bin + NodePath.delimiter + process.env.PATH,
  MINI_LINEAR_WORKER: NodePath.join(root, "scripts/worker.mjs"),
  MINI_LINEAR_HOME: home,
  T3CODE_DEV_SEED: "0",
  T3CODE_TELEMETRY_ENABLED: "false",
};
console.log(
  "Scripted Mini Linear • use Project factory and Factory defaults.\nAdd project → " +
    project +
    "\nBug fixture → " +
    broken,
);
if (!NodeFS.existsSync(NodePath.join(workspace, "node_modules")))
  throw Error("Install factory-workspace dependencies first.");
if (!t3) {
  NodeChildProcess.execFileSync("pnpm", ["build"], { cwd: workspace, stdio: "inherit" });
  env.FACTORY_CODE_HOME = home;
  env.FACTORY_CODE_PORT = test ? "0" : (process.env.MINI_LINEAR_PORT ?? "4587");
  delete env.FACTORY_CODE_PARENT;
} else {
  env.T3CODE_PORT_OFFSET = process.env.MINI_LINEAR_OFFSET ?? "14817";
}
const child = NodeChildProcess.spawn(
  process.execPath,
  t3
    ? ["scripts/dev-runner.ts", "dev:desktop", "--no-seed", "--home-dir", home]
    : ["server/main.ts"],
  {
    cwd: t3 ? NodePath.resolve(root, "../..") : workspace,
    env,
    stdio: !t3 ? ["ignore", "pipe", "inherit"] : "inherit",
  },
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});

if (!t3) {
  async function ready() {
    for await (const line of NodeReadline.createInterface({ input: child.stdout })) {
      const match = /^Factory Code ready at (http:\/\/127\.0\.0\.1:\d+)$/.exec(line);
      if (match) return match[1];
      console.log(line);
    }
    throw Error("Factory server exited before startup");
  }
  try {
    const origin = await ready();
    child.stdout.pipe(process.stdout);
    async function act(_tag, fields) {
      const headers = {
        origin,
        "x-factory-code": "1",
        "content-type": "application/json",
      };
      const res = await fetch(origin + "/api/action", {
        method: "POST",
        headers,
        body: JSON.stringify({ _tag, ...fields }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(_tag + " " + JSON.stringify(result));
      return result;
    }
    if (test) {
      const { exercise } = await import("./exercise.mjs");
      await exercise(origin, act, project, broken);
    } else {
      for (const path of [broken, project]) await act("Add", { path });
      console.log("Scripted Factory ready at " + origin);
    }
  } catch (error) {
    if (!test) child.kill();
    throw error;
  } finally {
    if (test) {
      if (child.exitCode === null && child.signalCode === null) {
        const ended = NodeEvents.once(child, "exit");
        child.kill();
        await ended;
      }
      NodeFS.rmSync(home, { recursive: true, force: true });
    }
  }
}
