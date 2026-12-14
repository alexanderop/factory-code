import { trackAgent } from "../listeners.ts";
import { agentEnvironment } from "../accounts.ts";
import { MissingSession, type NativeSession } from "./nativeSession.ts";
import { codexGoal } from "./providerGoals.ts";
import type { ThreadGoal } from "../../../shared/goals.ts";
import { codexApprovals, codexPolicy, matchesPolicy } from "./permissions.ts";
import type { PermissionMode } from "../../../shared/permissions.ts";
import { codexQuestions } from "./questions.ts";
import { imagePaths, withFiles } from "./steerFiles.ts";
import type { SteerFile } from "../../ports.ts";
import { spawn } from "node:child_process";
import { Schema as S } from "effect";
import type { Agent, AgentControl } from "../../ports.ts";
import { replyLimit } from "../../../shared/streaming.ts";
import { providerOutput } from "./provider-output.ts";

type Options = {
  compact?: boolean;
  goal?: ThreadGoal | undefined;
  session?: NativeSession | undefined;
  handoff?:
    | undefined
    | {
        items: readonly S.JsonObject[];
        input: string;
        stats: Omit<import("../../../shared/activity.ts").Handoff, "delivery">;
      };
  permission?: AgentControl["permission"];
  mode?: PermissionMode;
  ask?: AgentControl["ask"];
  ready?: AgentControl["ready"];
  cwd: string;
  model: string;
  effort: string;
  speed?: string;
  guidance: string;
  input: string;
  images: string[];
  tools: string[];
  sandbox: "workspace-write" | "read-only";
  signal: AbortSignal;
  progress: Parameters<Agent>[4];
};

const optional = S.optionalKey;
const string = optional(S.NullOr(S.String));

const error = optional(S.NullOr(S.Struct({ message: S.String })));

const identified = S.is(S.Struct({ userAgent: S.String }));
const turn = S.Struct({ id: S.String, status: string, error });

const item = S.Struct({
  id: S.String,
  type: S.String,
  phase: string,
  text: string,
  command: string,
  status: string,
  aggregatedOutput: string,
  exitCode: optional(S.NullOr(S.Int)),
  server: string,
  tool: string,
  arguments: optional(S.Json),
  error,
  query: string,
  changes: optional(
    S.Array(
      S.Struct({
        path: S.String,
        kind: S.Struct({ type: S.String }),
        diff: string,
      }),
    ),
  ),
});

const packet = S.is(
  S.Struct({
    id: optional(S.Union([S.String, S.Int])),
    method: optional(S.String),
    error: optional(
      S.NullOr(S.Struct({ message: S.String, code: optional(S.Int) })),
    ),
    result: optional(S.Json),
    params: optional(S.Json),
  }),
);

const started = S.is(
  S.Struct({ thread: S.Struct({ id: S.String }), model: string }),
);

const accepted = S.is(S.Struct({ turn }));
const steered = S.is(S.Struct({ turnId: S.String }));

const totals = S.Struct({
  inputTokens: S.Int,
  cachedInputTokens: S.Int,
  outputTokens: S.Int,
  reasoningOutputTokens: S.Int,
});

const event = S.is(
  S.Struct({
    threadId: S.String,
    turnId: optional(S.String),
    turn: optional(turn),
    item: optional(item),
    itemId: optional(S.String),
    delta: optional(S.String),
    tokenUsage: optional(
      S.Struct({
        modelContextWindow: optional(S.Json),
        last: optional(S.Json),
        total: totals,
      }),
    ),
  }),
);

const kinds = new Map([
  ["commandExecution", "command_execution"],
  ["fileChange", "file_change"],
  ["mcpToolCall", "mcp_tool_call"],
  ["webSearch", "web_search"],
  ["agentMessage", "agent_message"],
]);

// Each invocation owns a server. Native goals need a persistent thread and may start subsequent turns.
// Never replay a turn through exec after an ambiguous failure.
export function codexServer(options: Options) {
  const { cwd, signal, progress, model, effort } = options;

  return new Promise<string>((resolve, reject) => {
    const goal = options.goal ? codexGoal(options.goal, progress) : undefined;

    const child = spawn(
      "codex",
      [
        "app-server",
        "--listen",
        "stdio://",
        ...(goal ? ["-c", "features.goals=true"] : []),
        ...options.tools,
      ],
      {
        cwd,
        env: agentEnvironment(),
        signal: goal ? undefined : signal,
        stdio: "pipe",
      },
    );

    trackAgent(cwd, child);
    const questions = codexQuestions(options.ask, send);
    const approvals = codexApprovals(options.permission, send);

    const report = providerOutput(
      (line, detail) => progress(line, undefined, undefined, undefined, detail),
      cwd,
    );

    const observe = (value: {
      type: string;
      item?: object;
      model?: string;
      usage?: object;
    }) => report.write(JSON.stringify(value) + "\n");

    let done = false,
      threadId = "",
      turnId = "",
      actualModel = model;

    let active = "",
      text = "",
      commentary = false;

    let buffer = "",
      stderr = "";

    const resume = options.session?.resume;
    const forkAt = options.session?.forkAt;
    const path = options.session?.path;
    let baseline: typeof totals.Type | undefined;
    let availableHistory = false;
    let injecting = false;
    let waiting = 1;
    let sequence = 3;

    let pending:
      | { id: number; accept: () => void; fail: (reason: string) => void }
      | undefined;

    function steer(text: string, files: readonly SteerFile[]) {
      const message = withFiles(text, files);

      const images = imagePaths(files);

      return new Promise<void>((ok, fail) => {
        if (done || signal.aborted || pending || !turnId)
          return fail(Error("Codex is no longer ready to steer."));
        const id = ++sequence;

        const timer = setTimeout(
          () =>
            pending?.fail(
              "Codex did not confirm delivery. Check the thread before retrying.",
            ),
          15000,
        );

        const clear = () => {
          clearTimeout(timer);
          pending = undefined;
        };

        pending = {
          id,
          accept: () => {
            clear();
            ok();
          },
          fail: (reason) => {
            clear();
            fail(Error(reason));
          },
        };
        send({
          method: "turn/steer",
          id,
          params: {
            threadId,
            expectedTurnId: turnId,
            input: [
              { type: "text", text: message },
              ...images.map((path) => ({ type: "localImage", path })),
            ],
          },
        });
      });
    }

    let continuation: ReturnType<typeof setTimeout> | undefined;

    const timeout = goal
      ? undefined
      : setTimeout(() => end("Codex app-server timed out."), 600000);

    const setup = setTimeout(
      () => end("Codex app-server did not start a turn."),
      60000,
    );

    function abort() {
      end("Stopped");
    }

    function end(reason?: string | MissingSession) {
      if (done) return;
      done = true;
      pending?.fail(
        "Codex ended before confirming delivery. Check the thread before retrying.",
      );
      clearTimeout(timeout);
      clearTimeout(setup);
      clearTimeout(continuation);
      signal.removeEventListener("abort", abort);

      if (goal && threadId && child.stdin.writable && goal.active()) {
        if (turnId)
          send({
            id: "interrupt",
            method: "turn/interrupt",
            params: { threadId, turnId },
          });
        send({
          id: "clear",
          method: "thread/goal/clear",
          params: { threadId },
        });
        child.stdin.end();
        const cleanup = setTimeout(() => child.kill(), 2000);
        cleanup.unref();
        child.once("close", () => clearTimeout(cleanup));
      } else {
        child.stdin.end();
        child.kill();
      }

      const result = report.finish();

      if (signal.aborted) return reject(Error("Stopped"));

      if (reason instanceof MissingSession) return reject(reason);

      if (reason) return reject(Error(reason.slice(0, 1800)));

      if (options.compact) return resolve("Session compacted.");

      if (!result.text.trim() && questions.asked())
        return resolve("Asked for your input.");

      if (!result.text.trim())
        return reject(Error("No final report received from Codex."));
      resolve(result.text.trim());
    }

    function send(value: S.JsonObject) {
      child.stdin.write(JSON.stringify(value) + "\n");
    }

    function preview(value: string) {
      text = value.slice(-replyLimit);
      progress("", undefined, undefined, undefined, {
        preview: { text, commentary },
      });
    }

    let useNativeHistory = false;

    function prepareTurn(native: boolean) {
      if (!options.goal) return startTurn(native);
      useNativeHistory = native;
      send({
        id: "objective",
        method: "thread/goal/set",
        params: {
          threadId,
          objective: options.goal.objective,
          status: "paused",
        },
      });
    }

    function startTurn(native: boolean) {
      const history = options.handoff;
      const speed = options.speed ? { serviceTier: options.speed } : {};

      if (history?.stats.total)
        progress("", undefined, undefined, undefined, {
          handoff: { ...history.stats, delivery: native ? "messages" : "text" },
        });
      send({
        id: 3,
        method: "turn/start",
        params: {
          threadId,
          effort: effort || null,
          ...speed,
          input: [
            {
              type: "text",
              text: native && history ? history.input : options.input,
            },
            ...options.images.map((path) => ({ type: "localImage", path })),
          ],
        },
      });
    }

    function receive(raw: S.Json) {
      if (!packet(raw)) return;
      const { id, method, result, params } = raw;

      if (id !== undefined) {
        if (method) {
          if (approvals.handle(id, method, params, threadId, turnId)) return;

          if (
            method === "item/tool/requestUserInput" &&
            questions.request(id, params, threadId, turnId)
          )
            return;
          send({
            id,
            error: {
              code: -32601,
              message: "Interactive requests are unavailable.",
            },
          });

          return;
        }

        if (pending && id === pending.id) {
          if (raw.error || !steered(result) || result.turnId !== turnId)
            return pending.fail(
              raw.error?.message || "Codex did not confirm the intended turn.",
            );
          pending.accept();

          return;
        }

        if (goal && (id === "objective" || id === "activate")) {
          if (raw.error || !goal.update(result, threadId))
            return end(
              raw.error?.message || "Codex could not confirm the goal.",
            );

          if (id === "objective") startTurn(useNativeHistory);

          return;
        }

        if (injecting && id === "history") {
          injecting = false;

          if (raw.error) {
            // A rejected method is safe to replace with text before the first turn.
            if (raw.error.code === -32601 || raw.error.code === -32602)
              return prepareTurn(false);

            return end(
              raw.error.message || "Codex could not import the conversation.",
            );
          }

          if (result === undefined || result === null)
            return end("Codex did not confirm the history import.");

          return prepareTurn(true);
        }

        if (injecting || id !== waiting || waiting > 3) return;

        if (
          id === 2 &&
          resume &&
          raw.error?.message === "no rollout found for thread id " + resume
        )
          return end(new MissingSession("Codex session unavailable."));

        if (raw.error) return end(raw.error.message || "Codex request failed.");
        waiting++;

        if (id === 1) {
          availableHistory =
            identified(result) && /\/\d+\./.test(result.userAgent);
          send({ method: "initialized" });

          const policy = {
            cwd,
            model: model || null,
            ...codexPolicy(options.mode ?? "standard", options.sandbox),
            developerInstructions: options.guidance,
          };

          send({
            id: 2,
            method:
              forkAt || path
                ? "thread/fork"
                : resume
                  ? "thread/resume"
                  : "thread/start",
            params: resume
              ? {
                  ...policy,
                  threadId: resume,
                  ...(path ? { path } : undefined),
                  excludeTurns: true,
                  ...(forkAt ? { lastTurnId: forkAt } : undefined),
                }
              : { ...policy, ephemeral: !goal && !options.session },
          });
        } else if (id === 2) {
          if (!started(result)) return end("Codex returned no thread.");

          if (!matchesPolicy(options.mode ?? "standard", result))
            return end(
              "Codex did not confirm the requested permissions. Check your CLI and policy settings.",
            );

          if (
            resume &&
            (forkAt || path
              ? result.thread.id === resume
              : result.thread.id !== resume)
          )
            return end("Codex returned an unexpected session.");
          threadId = result.thread.id;
          actualModel = result.model || model;

          if (options.compact) {
            send({
              id: 3,
              method: "thread/compact/start",
              params: { threadId },
            });

            return;
          }

          if (availableHistory && options.handoff?.items.length) {
            injecting = true;
            send({
              id: "history",
              method: "thread/inject_items",
              params: { threadId, items: options.handoff.items },
            });
          } else prepareTurn(false);
        } else if (id === 3) {
          if (options.compact) {
            clearTimeout(setup);

            return;
          }

          if (!accepted(result)) return end("Codex returned no turn.");
          turnId = result.turn.id;

          if (options.session?.confirm(threadId)) options.session.point(turnId);
          clearTimeout(setup);

          if (goal)
            send({
              id: "activate",
              method: "thread/goal/set",
              params: { threadId, status: "active" },
            });
          options.ready?.(steer);
        }

        return;
      }

      if (goal && method === "thread/goal/updated") {
        if (
          goal.update(params, threadId) &&
          !turnId &&
          continuation &&
          !goal.active()
        )
          end();

        return;
      }

      if (
        !method ||
        !threadId ||
        !event(params) ||
        params.threadId !== threadId
      )
        return;

      // Codex replays the prior thread totals before accepting the next turn.
      if (
        resume &&
        waiting === 3 &&
        method === "thread/tokenUsage/updated" &&
        params.tokenUsage
      ) {
        baseline = params.tokenUsage.total;

        return;
      }

      if (method === "serverRequest/resolved") {
        approvals.observe(method, params);

        return questions.resolve(params);
      }

      if (method === "turn/started" && !turnId && params.turn) {
        clearTimeout(continuation);
        continuation = undefined;
        turnId = params.turn.id;
      }

      if (!turnId || (params.turnId ?? params.turn?.id) !== turnId) return;
      approvals.observe(method, params);
      const data = params.item;

      if (
        method === "item/started" &&
        data?.type === "fileChange" &&
        data.changes
      )
        approvals.changes(data.id, data.changes);

      if ((method === "item/started" || method === "item/completed") && data) {
        const type = kinds.get(data.type);

        if (!type) return;
        const starting = method === "item/started";

        if (starting && text) preview("");

        if (type === "agent_message") {
          active = starting ? data.id : "";
          commentary = data.phase === "commentary";

          if (starting) return;

          if (questions.message(data.id, data)) {
            if (text) preview("");

            return;
          }

          if (commentary && text) preview("");
        }

        observe({
          type: starting ? "item.started" : "item.completed",
          item: {
            type,
            providerItem: data,
            id: data.id,
            text: data.text,
            phase: data.phase,
            status: data.status,
            command: data.command,
            aggregated_output: data.aggregatedOutput,
            exit_code: data.exitCode,
            changes: data.changes?.map((c) => ({
              path: c.path,
              kind: c.kind.type,
            })),
            server: data.server,
            tool: data.tool,
            arguments: data.arguments,
            error: data.error,
            query: data.query,
          },
        });
      } else if (
        method === "item/agentMessage/delta" &&
        active &&
        params.itemId === active &&
        params.delta
      ) {
        preview(text + params.delta);
      } else if (method === "thread/tokenUsage/updated" && params.tokenUsage) {
        const total = params.tokenUsage.total;

        const delta = (key: keyof typeof total) =>
          Math.max(0, total[key] - (baseline?.[key] ?? 0));

        observe({
          type: "turn.completed",
          model: actualModel,
          usage: {
            model_context_window: params.tokenUsage.modelContextWindow,
            last: params.tokenUsage.last,
            input_tokens: delta("inputTokens"),
            cached_input_tokens: delta("cachedInputTokens"),
            output_tokens: delta("outputTokens"),
            reasoning_output_tokens: delta("reasoningOutputTokens"),
          },
        });
      } else if (method === "turn/completed" && params.turn) {
        if (goal && params.turn.status === "completed") {
          goal.finishTurn();

          if (goal.active() && !questions.asked()) {
            pending?.fail(
              "Codex finished this turn before confirming delivery.",
            );
            turnId = "";
            active = "";
            preview("");
            continuation = setTimeout(
              () =>
                end("Codex did not continue the active goal. Resume to retry."),
              30000,
            );

            return;
          }
        }

        end(
          params.turn.status === "completed"
            ? undefined
            : params.turn.error?.message || "Codex turn failed.",
        );
      }
    }

    child.on("error", (err) => end(err.message));
    child.on("close", () =>
      end(
        stderr.trim() ||
          "Codex app-server exited before the reply was complete.",
      ),
    );
    child.stdin.on("error", (err) => end(err.message));
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-1800);
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (done || signal.aborted) return;
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop() ?? "";

      if (buffer.length > 8000000)
        return end("Codex packet exceeded the size limit.");

      for (const line of lines) {
        if (done || signal.aborted) return;

        if (!line.trim()) continue;

        try {
          receive(JSON.parse(line));
        } catch {
          return end("Unable to process Codex app-server output.");
        }
      }
    });

    if (goal) {
      if (signal.aborted) return abort();
      signal.addEventListener("abort", abort, { once: true });
    }

    send({
      id: 1,
      method: "initialize",
      params: {
        clientInfo: {
          name: "factory_code",
          title: "Factory Code",
          version: "0.1.0",
        },
        capabilities: { experimentalApi: !!goal || !!path },
      },
    });
  });
}
