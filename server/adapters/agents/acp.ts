import { trackAgent } from "../listeners.ts";
import { replyLimit } from "../../../shared/streaming.ts";
import { isAbsolute } from "node:path";
import { spawn } from "node:child_process";
import { Schema as S } from "effect";
import type { Agent, RequestPermission } from "../../ports.ts";
import { agentEnvironment } from "../accounts.ts";

const frame = S.decodeUnknownSync(
  S.Struct({
    id: S.optionalKey(S.Union([S.String, S.Int])),
    method: S.optionalKey(S.String),
    result: S.optionalKey(S.Json),
    error: S.optionalKey(S.Json),
    params: S.optionalKey(S.Json),
  }),
);

const started = S.decodeUnknownSync(S.Struct({ sessionId: S.String }));

const update = S.is(
  S.Struct({
    sessionId: S.String,
    update: S.Struct({
      sessionUpdate: S.String,
      title: S.optionalKey(S.String),
      status: S.optionalKey(S.String),
      content: S.optionalKey(S.Json),
    }),
  }),
);

const message = S.is(S.Struct({ type: S.Literal("text"), text: S.String }));

const permission = S.is(
  S.Struct({
    sessionId: S.String,
    toolCall: S.Struct({
      title: S.optionalKey(S.String),
      rawInput: S.optionalKey(S.Json),
    }),
    options: S.Array(S.Struct({ optionId: S.String, kind: S.String })),
  }),
);

export function acpCommand(provider: string) {
  switch (provider) {
    case "copilot":
      return { cli: "copilot", args: ["--acp", "--stdio"] };
    case "gemini":
      return { cli: "gemini", args: ["--acp"] };
    case "opencode":
      return { cli: "opencode", args: ["acp"] };
    case "acp": {
      const cli = process.env.FACTORY_CODE_ACP;

      if (!cli) return;

      if (!isAbsolute(cli) && !/^[-\w.]+$/.test(cli))
        throw Error("Choose an absolute ACP executable or a command on PATH.");

      const args = S.decodeUnknownSync(S.Array(S.String))(
        JSON.parse(process.env.FACTORY_CODE_ACP_ARGS ?? "[]"),
      );

      return { cli, args };
    }

    default:
      return;
  }
}

export function acpTurn(
  command: NonNullable<ReturnType<typeof acpCommand>>,
  cwd: string,
  model: string,
  input: string,
  signal: AbortSignal,
  progress: Parameters<Agent>[4],
  request?: RequestPermission,
) {
  signal.throwIfAborted();

  return new Promise<string>((resolve, reject) => {
    const child = spawn(command.cli, command.args, {
      cwd,
      env: agentEnvironment(),
      stdio: "pipe",
    });

    trackAgent(cwd, child);

    let ended = false,
      session = "",
      output = "",
      buffer = "",
      step = 0;

    const jobs = new Map<string | number, () => void>();

    const limit = setTimeout(
      () => finish(Error("ACP request timed out.")),
      600000,
    );

    const timeout = setTimeout(
      () => finish(Error("ACP initialization timed out.")),
      30000,
    );

    function finish(error?: Error) {
      if (ended) return;
      ended = true;
      clearTimeout(limit);
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);

      for (const close of jobs.values()) close();
      child.stdin.end();
      child.kill();

      if (error) reject(error);
      else resolve(output.trim() || "Agent finished.");
    }

    function send(data: S.JsonObject) {
      if (!ended)
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
    }

    function cancel() {
      if (session)
        send({ method: "session/cancel", params: { sessionId: session } });
      finish(Error("Agent interrupted."));
    }

    function call(method: string, params: S.JsonObject) {
      step++;
      send({ id: step, method, params });
    }

    function prompt() {
      clearTimeout(timeout);
      call("session/prompt", {
        sessionId: session,
        prompt: [{ type: "text", text: input }],
      });
    }

    function handle(line: string) {
      const { id, method, result, error, params } = frame(JSON.parse(line));

      if (method) {
        if (id !== undefined) {
          if (
            method !== "session/request_permission" ||
            !session ||
            !permission(params) ||
            params.sessionId !== session
          ) {
            send({
              id,
              error: { code: -32601, message: "Capability unavailable" },
            });

            return;
          }

          const allow = params.options.find((o) => o.kind === "allow_once");
          const deny = params.options.find((o) => o.kind === "reject_once");

          const reply = (approved: boolean) => {
            jobs.delete(id);
            const option = approved ? allow : deny;
            send({
              id,
              result: {
                outcome: option
                  ? { outcome: "selected", optionId: option.optionId }
                  : { outcome: "cancelled" },
              },
            });
          };

          if (jobs.has(id)) return;

          if (!request || !allow) return reply(false);
          jobs.set(
            id,
            request(
              {
                title: params.toolCall.title || "ACP tool",
                scope: cwd,
                reason: "",
                details: JSON.stringify(
                  params.toolCall.rawInput ?? params.toolCall,
                  null,
                  2,
                ),
                session: false,
              },
              (choice) => reply(choice === "allow"),
            ),
          );
        } else if (
          method === "session/update" &&
          session &&
          update(params) &&
          params.sessionId === session
        ) {
          const u = params.update;

          if (u.sessionUpdate === "agent_message_chunk" && message(u.content)) {
            output += u.content.text;
            progress("", undefined, undefined, undefined, {
              preview: { text: output.slice(-replyLimit), commentary: false },
            });
          } else if (u.sessionUpdate.startsWith("tool_call") && u.title)
            progress([u.title, u.status].filter(Boolean).join(" · "));

          if (output.length > 4000000) throw Error("ACP reply too large.");
        }

        return;
      }

      if (id !== step) return;

      if (error)
        throw Error(
          "ACP request failed at step " +
            step +
            ". Check the agent, sign-in and model.",
        );

      if (step === 1) {
        S.decodeUnknownSync(S.Struct({ protocolVersion: S.Literal(1) }))(
          result,
        );
        call("session/new", { cwd, mcpServers: [] });
      } else if (step === 2) {
        session = started(result).sessionId;

        if (!session) throw Error("Missing ACP session.");

        if (model)
          call("session/set_model", { sessionId: session, modelId: model });
        else prompt();
      } else if (step === 3 && model) prompt();
      else {
        const { stopReason } = S.decodeUnknownSync(
          S.Struct({ stopReason: S.String }),
        )(result);

        if (stopReason !== "end_turn")
          throw Error("ACP stopped · " + stopReason);
        finish();
      }
    }

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      try {
        buffer += chunk;

        if (buffer.length > 8000000) throw Error("ACP message too large.");
        let index;

        while (!ended && (index = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, index).trim();
          buffer = buffer.slice(index + 1);

          if (line) handle(line);
        }
      } catch (error) {
        finish(error instanceof Error ? error : Error("Invalid ACP message."));
      }
    });
    child.stderr.resume();
    child.on("error", finish);
    child.stdin.on("error", finish);
    child.on("close", () =>
      finish(
        Error(
          "ACP agent exited before completing the request. Check CLI authentication.",
        ),
      ),
    );
    signal.addEventListener("abort", cancel, { once: true });
    call("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: "factory-code", version: "0.1.0" },
    });
  });
}
