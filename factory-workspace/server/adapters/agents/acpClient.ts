import { trackAgent } from "../listeners.ts";
import { spawn } from "node:child_process";
import { Schema as S } from "effect";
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

export type Command = { cli: string; args: readonly string[] };

// Only these client-generated diagnostics are safe to show in the picker.
// Agent stderr and JSON-RPC error payloads may contain private configuration.
export class AcpDiagnostic extends Error {}

type Reply = (response: S.JsonObject) => void;

type Request = (params: S.Json, reply: Reply) => void;

// ACP uses newline-delimited JSON-RPC. An agent may ask for permission or
// publish notifications while a client request is still in flight.
export function acpClient(
  command: Command,
  cwd: string,
  signal: AbortSignal,
  onUpdate: (params: S.Json) => void,
  onPermission?: Request,
) {
  signal.throwIfAborted();

  const child = spawn(command.cli, command.args, {
    cwd,
    env: agentEnvironment(),
    stdio: "pipe",
  });

  trackAgent(cwd, child);

  let sequence = 0,
    buffer = "";

  let ended: Error | undefined;

  const pending = new Map<
    number,
    {
      method: string;
      resolve: (value: S.Json) => void;
      reject: (reason: Error) => void;
    }
  >();

  const incoming = new Set<string | number>();

  function send(data: S.JsonObject) {
    if (!ended)
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  }

  function close(error = Error("ACP connection closed.")) {
    if (ended) return;
    ended = error;
    signal.removeEventListener("abort", abort);

    for (const job of pending.values()) job.reject(error);
    pending.clear();
    child.stdin.end();
    child.kill();
    const force = setTimeout(() => child.kill("SIGKILL"), 1000);
    force.unref();
    child.once("close", () => clearTimeout(force));
  }

  function abort() {
    close(
      new AcpDiagnostic(
        signal.reason?.name === "TimeoutError"
          ? "ACP request timed out."
          : "Agent interrupted.",
      ),
    );
  }

  function call(method: string, params: S.JsonObject) {
    return new Promise<S.Json>((resolve, reject) => {
      if (ended) return reject(ended);
      const id = ++sequence;
      pending.set(id, { method, resolve, reject });
      send({ id, method, params });
    });
  }

  function handle(line: string) {
    const { id, method, params, result, error } = frame(JSON.parse(line));

    if (method) {
      if (id === undefined) {
        if (method === "session/update") onUpdate(params ?? null);

        return;
      }

      if (incoming.has(id)) return;
      incoming.add(id);

      const reply: Reply = (response) => {
        if (incoming.delete(id)) send({ id, ...response });
      };

      if (method === "session/request_permission") {
        if (onPermission) onPermission(params ?? null, reply);
        else reply({ result: { outcome: { outcome: "cancelled" } } });
      } else
        reply({ error: { code: -32601, message: "Capability unavailable" } });

      return;
    }

    if (!S.is(S.Int)(id)) return;
    const job = pending.get(id);

    if (!job) return;
    pending.delete(id);

    if (error != null) {
      const auth = S.is(S.Struct({ code: S.Literal(-32000) }))(error);
      job.reject(
        auth
          ? new AcpDiagnostic("Sign in to the agent CLI first.")
          : Error(
              "ACP rejected " +
                job.method +
                ". Check the account and selected model.",
            ),
      );
    } else job.resolve(result ?? null);
  }

  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    try {
      buffer += chunk;

      if (buffer.length > 8000000) throw Error();
      let index;

      while (!ended && (index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);

        if (line) handle(line);
      }
    } catch {
      close(Error("Invalid or oversized ACP response."));
    }
  });
  let missingLibrary = false;
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    if (
      text.includes("Library not loaded:") ||
      text.includes("error while loading shared libraries")
    )
      missingLibrary = true;
  });
  child.on("error", () => close(Error("Could not launch the agent CLI.")));
  child.stdin.on("error", () => close(Error("Agent CLI closed its input.")));
  child.on("close", () =>
    close(
      missingLibrary
        ? new AcpDiagnostic(
            "The CLI cannot start because a required library is missing. Repair the CLI installation.",
          )
        : Error("Agent CLI exited. Check installation and sign-in."),
    ),
  );
  signal.addEventListener("abort", abort, { once: true });

  return { call, close, send };
}
