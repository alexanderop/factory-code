import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ListeningServer } from "../../shared/terminal.ts";

const execute = promisify(execFile);

// Only show listeners owned by this PTY's process tree. Text printed in
// terminal output is neither evidence of a listener nor authority to stop it.
export async function listeners(root: number) {
  const options = { timeout: 3500, maxBuffer: 2_000_000 };
  const parents = new Map<number, number>();
  const { stdout } = await execute("ps", ["-axo", "pid=,ppid="], options);

  for (const row of stdout.trim().split("\n")) {
    const [pid, parent] = row.trim().split(/\s+/).map(Number);
    parents.set(pid, parent);
  }

  const children = new Set([root]);

  for (let size = 0; size !== children.size;) {
    size = children.size;

    for (const [pid, parent] of parents)
      if (children.has(parent)) children.add(pid);
  }

  if (children.size > 512) throw Error("Too many processes in this terminal.");
  let report: string;

  try {
    report = (
      await execute(
        "lsof",
        [
          "-nP",
          "-a",
          "-p",
          [...children].join(","),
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

    if (!match || !children.has(pid)) continue;
    const port = Number(match[2]);
    const host = match[1] === "[::1]" ? "[::1]" : "127.0.0.1";
    found.set(pid + "/" + port, {
      pid,
      name,
      port,
      url: "http://" + host + ":" + port,
    });
  }

  return [...found.values()];
}
