import { AsyncLocalStorage } from "node:async_hooks";
import { type ChildProcess, execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ListeningServer } from "../../shared/terminal.ts";

const execute = promisify(execFile);

export type ListenerRoot = { source: string; identity: string };

const agents = new Map<number, ListenerRoot & { cwd: string }>();

export const agentStarted = new AsyncLocalStorage<
  ((pid: number) => void) | undefined
>();

export function trackAgent(cwd: string, child: ChildProcess) {
  const pid = child.pid;

  if (!pid) return;
  const root = { cwd, source: "Agent", identity: crypto.randomUUID() };
  agents.set(pid, root);
  agentStarted.getStore()?.(pid);
  child.once("exit", () => {
    if (agents.get(pid) === root) agents.delete(pid);
  });
}

export function agentRoots(cwd: string) {
  const roots = new Map<number, ListenerRoot>();

  for (const [pid, root] of agents) if (root.cwd === cwd) roots.set(pid, root);

  return roots;
}

// Only trust process trees we started. A URL printed in output or an
// unrelated process using the same directory never grants stop authority.
export async function listeners(roots: ReadonlyMap<number, ListenerRoot>) {
  if (!roots.size) return [];
  const options = { timeout: 3500, maxBuffer: 2_000_000 };
  const parents = new Map<number, number>();
  const started = new Map<number, string>();

  const { stdout } = await execute(
    "ps",
    ["-axo", "pid=,ppid=,lstart="],
    options,
  );

  for (const row of stdout.trim().split("\n")) {
    const [pid, parent, ...time] = row.trim().split(/\s+/);
    parents.set(Number(pid), Number(parent));
    started.set(Number(pid), time.join(" "));
  }

  const children = new Map(roots);

  for (let size = 0; size !== children.size;) {
    size = children.size;

    for (const [pid, parent] of parents) {
      const owner = children.get(parent);

      if (owner && !children.has(pid)) children.set(pid, owner);
    }
  }

  if (children.size > 512) throw Error("Too many processes in this workspace.");
  let report: string;

  try {
    report = (
      await execute(
        "lsof",
        [
          "-nP",
          "-a",
          "-p",
          [...children.keys()].join(","),
          "-iTCP",
          "-sTCP:LISTEN",
          "-Fpcn",
        ],
        options,
      )
    ).stdout;
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === 1) return [];
    throw Error("Server discovery requires ps and lsof.");
  }

  const found = new Map<string, ListeningServer>();

  let pid = 0,
    name = "";

  for (const line of report.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));

    if (line.startsWith("c")) name = line.slice(1, 80);
    const match = /^n(127\.0\.0\.1|\[::1\]|\*|0\.0\.0\.0):(\d+)$/.exec(line);

    const owner = children.get(pid);

    if (!match || !owner || !started.has(pid)) continue;
    const port = Number(match[2]);
    const host = match[1] === "[::1]" ? "[::1]" : "127.0.0.1";
    found.set(pid + "/" + port, {
      pid,
      source: owner.source,
      identity: owner.identity + "/" + started.get(pid),
      name,
      port,
      url: "http://" + host + ":" + port,
    });
  }

  return [...found.values()];
}
