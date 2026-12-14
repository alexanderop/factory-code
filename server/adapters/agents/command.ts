import { trackAgent } from "../listeners.ts";
import type { claudeSession } from "./nativeSession.ts";
import type { ThreadGoal } from "../../../shared/goals.ts";
import { claudeGoal } from "./providerGoals.ts";
import type { Agent, AgentControl } from "../../ports.ts";
import { claudeFiles } from "./steerFiles.ts";
import { claudeInput } from "./claudeInput.ts";
import { agentEnvironment } from "../accounts.ts";
import { spawn } from "node:child_process";
import { providerOutput } from "./provider-output.ts";

export function command(
  cwd: string,
  program: string,
  args: string[],
  input: string,
  signal: AbortSignal,
  progress?: Parameters<Agent>[4],
  ready?: AgentControl["ready"],
  folder?: ReturnType<typeof claudeFiles>,
  ask?: AgentControl["ask"],
  permission?: AgentControl["permission"],
  skill?: string,
  goal?: ThreadGoal,
  session?: ReturnType<typeof claudeSession>,
) {
  return new Promise<string>((ok, fail) => {
    const child = spawn(program, args, {
      cwd,
      env: agentEnvironment(),
      signal,
      timeout: goal ? 0 : 600000,
      stdio: "pipe",
    });

    trackAgent(cwd, child);

    let out = "",
      err = "";

    const interactive =
      ready && folder
        ? claudeInput(
            child.stdin,
            input,
            ready,
            folder,
            ask,
            permission,
            skill,
            cwd,
          )
        : undefined;

    const loop = goal && progress ? claudeGoal(goal, progress) : undefined;

    const stream = progress
      ? providerOutput(
          (line, detail) =>
            progress(line, undefined, undefined, undefined, detail),
          cwd,
          undefined,
          (event) => {
            session?.observe(event);

            return loop?.observe(event) || !!interactive?.observe(event);
          },
        )
      : null;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (s: string) => {
      if (signal.aborted) return;

      if (stream) stream.write(s);
      else out = (out + s).slice(-60000);
    });
    child.stderr.on("data", (s) => {
      err = (err + s).slice(-4000);
    });
    child.on("error", (e) => {
      interactive?.finish();
      fail(e);
    });
    child.on("close", (code) => {
      interactive?.finish();

      if (signal.aborted) return fail(Error("Stopped"));
      const issue = session?.failure();

      if (issue) return fail(issue);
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

      if (input === "/compact" && session) return ok("Session compacted.");
      const text = result?.text ?? out;

      if (!text.trim())
        return fail(Error("No final report received from " + program));

      if (loop && !loop.finish())
        return fail(
          Error(
            "Claude could not confirm the goal check. Inspect the worktree and set a new goal to retry.",
          ),
        );
      ok(text.trim());
    });
    child.stdin.on("error", () => interactive?.finish());

    if (!interactive) child.stdin.end(input);
  });
}
