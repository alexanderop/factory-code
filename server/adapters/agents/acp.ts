import { isAbsolute } from "node:path";
import { Schema as S } from "effect";
import { replyLimit } from "../../../shared/streaming.ts";
import type { Agent, RequestPermission } from "../../ports.ts";
import type { Effort } from "../../../shared/models.ts";
import { acpClient, type Command } from "./acpClient.ts";
import { sessionOptions } from "./acpOptions.ts";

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

const initialized = S.decodeUnknownSync(
  S.Struct({
    protocolVersion: S.Literal(1),
    agentCapabilities: S.optionalKey(
      S.Struct({
        sessionCapabilities: S.optionalKey(
          S.Struct({
            delete: S.optionalKey(S.Json),
            close: S.optionalKey(S.Json),
          }),
        ),
      }),
    ),
  }),
);

const configUpdate = S.is(
  S.Struct({
    sessionId: S.String,
    update: S.Struct({
      sessionUpdate: S.Literal("config_option_update"),
      configOptions: S.Array(S.Json),
    }),
  }),
);

type Turn = {
  input: string;
  effort: Effort;
  progress: Parameters<Agent>[4];
  request?: RequestPermission | undefined;
};

// Discovery and turns share the handshake and selection logic. Only a turn
// can submit a prompt or forward a permission request to the user.
async function session(
  command: Command,
  cwd: string,
  model: string,
  signal: AbortSignal,
  turn?: Turn,
) {
  signal.throwIfAborted();

  let sessionId = "",
    output = "";

  let configuration: S.Json = null;
  let latest: { sessionId: string; data: S.Json } | undefined;
  const advertised = Promise.withResolvers<void>();
  const jobs = new Set<() => void>();
  const timeout = new AbortController();

  const deadline = setTimeout(
    () => timeout.abort(new DOMException("ACP timeout", "TimeoutError")),
    turn ? 30000 : 12000,
  );

  const lifetime = AbortSignal.any([
    signal,
    timeout.signal,
    AbortSignal.timeout(600000),
  ]);

  function cancel() {
    if (sessionId && turn)
      client.send({ method: "session/cancel", params: { sessionId } });
  }

  signal.addEventListener("abort", cancel, { once: true });

  const client = acpClient(
    command,
    cwd,
    lifetime,
    (params) => {
      if (
        configUpdate(params) &&
        (!sessionId || params.sessionId === sessionId)
      ) {
        latest = { sessionId: params.sessionId, data: params.update };

        if (sessionId) {
          configuration = params.update;

          if (sessionOptions(configuration).items.length) advertised.resolve();
        }
      }

      if (
        !turn ||
        !sessionId ||
        !update(params) ||
        params.sessionId !== sessionId
      )
        return;
      const u = params.update;

      if (u.sessionUpdate === "agent_message_chunk" && message(u.content)) {
        output += u.content.text;

        if (output.length > 4000000) throw Error("ACP reply too large.");
        turn.progress("", undefined, undefined, undefined, {
          preview: { text: output.slice(-replyLimit), commentary: false },
        });
      } else if (u.sessionUpdate.startsWith("tool_call") && u.title)
        turn.progress([u.title, u.status].filter(Boolean).join(" · "));
    },
    (params, respond) => {
      if (
        !turn ||
        !sessionId ||
        !permission(params) ||
        params.sessionId !== sessionId
      ) {
        respond({ result: { outcome: { outcome: "cancelled" } } });

        return;
      }

      const allow = params.options.find((o) => o.kind === "allow_once");
      const deny = params.options.find((o) => o.kind === "reject_once");
      let remove: (() => void) | undefined;

      const reply = (approved: boolean) => {
        if (remove) jobs.delete(remove);
        const option = approved ? allow : deny;
        respond({
          result: {
            outcome: option
              ? { outcome: "selected", optionId: option.optionId }
              : { outcome: "cancelled" },
          },
        });
      };

      if (!turn.request || !allow) return reply(false);
      remove = turn.request(
        {
          title: params.toolCall.title || "ACP tool",
          scope: cwd,
          reason: "",
          details: JSON.stringify(params.toolCall.rawInput ?? null, null, 2),
          session: false,
        },
        (choice) => reply(choice === "allow"),
      );
      jobs.add(remove);
    },
  );

  const { call } = client;
  let cleanup = "";

  async function configure(configId: string, value: string) {
    const before = latest;

    const response = await call("session/set_config_option", {
      sessionId,
      configId,
      value,
    });

    if (before === latest) configuration = response;
  }

  try {
    const init = initialized(
      await call("initialize", {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: "factory-code", version: "0.1.0" },
      }),
    );

    const supported = init.agentCapabilities?.sessionCapabilities;

    if (!turn)
      cleanup = supported?.delete
        ? "session/delete"
        : supported?.close
          ? "session/close"
          : "";
    const setup = await call("session/new", { cwd, mcpServers: [] });
    sessionId = started(setup).sessionId;

    if (!sessionId) throw Error("Missing ACP session.");
    configuration = latest?.sessionId === sessionId ? latest.data : setup;

    // Some agents send the model selector only after session/new.
    if ((!turn || model) && !sessionOptions(configuration).items.length) {
      const timer = setTimeout(() => advertised.resolve(), turn ? 1200 : 5000);
      const stop = () => advertised.resolve();
      lifetime.addEventListener("abort", stop, { once: true });
      await advertised.promise;
      clearTimeout(timer);
      lifetime.removeEventListener("abort", stop);
      lifetime.throwIfAborted();
    }

    const options = sessionOptions(configuration);

    if (model && options.modelId) {
      // Copilot may report a different model than the one it will run.
      await configure(options.modelId, model);
      const applied = sessionOptions(configuration).current;

      if (applied && applied !== model)
        throw Error("The agent did not apply the selected model.");
    } else if (model && turn) {
      await call("session/set_model", { sessionId, modelId: model });
    }

    if (!turn) return { configuration, output };

    if (turn.effort) {
      const { effortId, levels } = sessionOptions(configuration);

      if (!effortId || !levels.includes(turn.effort))
        throw Error(
          "The agent does not offer that reasoning effort for this model.",
        );
      await configure(effortId, turn.effort);
    }

    clearTimeout(deadline);

    const result = await call("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text: turn.input }],
    });

    const { stopReason } = S.decodeUnknownSync(
      S.Struct({ stopReason: S.String }),
    )(result);

    if (stopReason !== "end_turn") throw Error("ACP stopped · " + stopReason);

    return { configuration, output };
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener("abort", cancel);

    for (const close of jobs) close();

    if (cleanup && sessionId) {
      const timer = setTimeout(() => client.close(), 1000);
      await call(cleanup, { sessionId }).catch(() => undefined);
      clearTimeout(timer);
    }

    client.close();
  }
}

export async function probeAcp(
  command: Command,
  cwd: string,
  model: string,
  signal: AbortSignal,
) {
  return (await session(command, cwd, model, signal)).configuration;
}

export async function acpTurn(
  command: Command,
  cwd: string,
  model: string,
  input: string,
  signal: AbortSignal,
  progress: Parameters<Agent>[4],
  request?: RequestPermission,
  effort: Effort = "",
) {
  const { output } = await session(command, cwd, model, signal, {
    input,
    progress,
    request,
    effort,
  });

  return output.trim() || "Agent finished.";
}
