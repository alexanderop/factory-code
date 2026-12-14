import type { Server } from "node:http";
import { Schema as S } from "effect";
import { WebSocketServer, WebSocket } from "ws";
import {
  TerminalAction,
  TerminalReply,
  terminalProtocol,
} from "../../../shared/terminal.ts";
import type { Store } from "../../ports.ts";
import { terminals } from "../terminal.ts";
import { explain } from "../../domain/errors.ts";

const decode = S.decodeSync(S.fromJsonString(TerminalAction));

type Shells = ReturnType<typeof terminals>;

// Long-lived HTTP response bodies compete with the workspace event stream,
// uploads and other tabs. Each visible pane uses one duplex socket instead.
type Desktop = { store: Store; tokens: ReadonlyMap<string, string> };

export function terminalSockets(
  server: Server,
  shells: Shells,
  desktop?: Desktop,
) {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
    perMessageDeflate: false,
  });

  server.on("upgrade", (request, socket, head) => {
    const host = "127.0.0.1:" + request.socket.localPort;
    const headers = request.headers;

    if (
      request.url !== "/api/terminal" ||
      headers.host !== host ||
      headers.origin !== "http://" + host ||
      headers["sec-websocket-protocol"] !== terminalProtocol ||
      headers["user-agent"]?.includes("FactoryCodePreview") ||
      headers["sec-fetch-site"] === "cross-site"
    ) {
      socket.destroy();

      return;
    }

    sockets.handleUpgrade(request, socket, head, (connection) =>
      connect(connection, shells, desktop),
    );
  });

  return () => {
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
  };
}

function connect(
  socket: WebSocket,
  shells: Shells,
  desktop?: Desktop,
  authorize?: (id: string) => void,
) {
  let bridge: WebSocket | undefined;

  let binding:
    | { id: string; slot: string; session: string; detach: () => void }
    | undefined;

  const timeout = setTimeout(() => socket.terminate(), 15000);
  socket.on("error", () => socket.terminate());
  socket.once("close", () => {
    clearTimeout(timeout);
    binding?.detach();
    bridge?.close();
  });
  socket.on("message", (data, binary) => {
    if (socket.readyState !== WebSocket.OPEN) return;

    try {
      if (binary) throw Error("Unexpected terminal data.");
      const action = decode(data.toString());

      if (bridge) {
        if (
          bridge.readyState !== WebSocket.OPEN ||
          bridge.bufferedAmount > 1024 * 1024
        )
          throw Error("Remote terminal disconnected.");
        bridge.send(JSON.stringify(action));

        return;
      }

      if (TerminalAction.guards.Attach(action)) {
        if (binding || action.workspace === undefined)
          throw Error("Invalid terminal attachment.");
        authorize?.(action.id);

        if (desktop && desktop.store.get(action.id).remote) {
          bridge = relay(socket, desktop, action);
          bridge.once("open", () => clearTimeout(timeout));

          return;
        }

        const shell = shells.handle(action);

        if (!shell) throw Error("Terminal unavailable.");
        clearTimeout(timeout);
        socket.send(
          JSON.stringify(
            TerminalReply.cases.Ready.make({ session: shell.session }),
          ),
        );

        const detach = shell.attach((chunk) => {
          if (socket.readyState !== WebSocket.OPEN) return;

          if (chunk === null) socket.close(1000);
          else if (socket.bufferedAmount > 10 * 1024 * 1024) socket.terminate();
          else socket.send(Buffer.from(chunk));
        });

        binding = {
          id: action.id,
          slot: action.slot,
          session: shell.session,
          detach,
        };

        return;
      }

      if (
        !binding ||
        binding.id !== action.id ||
        binding.slot !== action.slot ||
        binding.session !== action.session
      )
        throw Error("Terminal session changed.");
      shells.handle(action);
    } catch (error) {
      socket.send(
        JSON.stringify(
          TerminalReply.cases.Failed.make({
            message: explain(error).slice(0, 320),
          }),
        ),
      );
      socket.close(1008);
    }
  });
}

function relay(
  socket: WebSocket,
  { store, tokens }: Desktop,
  action: Extract<TerminalAction, { _tag: "Attach" }>,
) {
  const run = store.get(action.id);
  const remote = run.remote!;

  const env = store
    .state()
    .environments.find((e) => e.id === remote.environment);

  if (
    !env ||
    (store.state().daily?.access?.[remote.environment] ?? "Full") !== "Full" ||
    !remote.interactive ||
    !remote.version ||
    run.archived ||
    env.projects[run.project] !== remote.project ||
    !env.capabilities[run.project]?.terminal
  )
    throw Error("Remote shell unavailable.");
  const url = new URL(env.url);
  const token = tokens.get(env.tokenKey);

  if (
    !token ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && url.hostname === "127.0.0.1")
    )
  )
    throw Error("Check the runner connection.");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/v1/terminal";

  const upstream = new WebSocket(url, terminalProtocol, {
    handshakeTimeout: 10000,
    perMessageDeflate: false,
    maxPayload: 10 * 1024 * 1024,
    headers: {
      Authorization: "Bearer " + token,
      "X-Factory-Project": remote.project,
    },
  });

  upstream.on("error", () => socket.close(1011));
  upstream.on("close", () => socket.close());
  upstream.on("open", () => upstream.send(JSON.stringify(action)));
  upstream.on("message", (data, binary) => {
    if (
      socket.readyState !== WebSocket.OPEN ||
      socket.bufferedAmount > 10 * 1024 * 1024
    ) {
      upstream.terminate();

      return;
    }

    socket.send(data, { binary });
  });

  return upstream;
}

export function runnerTerminals(
  server: Server,
  store: Store,
  scope: (alias: string, id: string) => string,
  authenticate: (value: Buffer) => boolean,
  shells = terminals(store),
) {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
    perMessageDeflate: false,
  });

  server.on("upgrade", (request, socket, head) => {
    const headers = request.headers;
    const alias = headers["x-factory-project"];

    if (
      request.url !== "/v1/terminal" ||
      headers.origin !== undefined ||
      !alias ||
      Array.isArray(alias) ||
      headers["sec-websocket-protocol"] !== terminalProtocol ||
      !authenticate(Buffer.from(headers.authorization ?? ""))
    ) {
      socket.destroy();

      return;
    }

    sockets.handleUpgrade(request, socket, head, (connection) =>
      connect(connection, shells, undefined, (id) => {
        scope(alias, id);
        const run = store.get(id);

        if (!run.paired || run.archived)
          throw Error("Choose an active paired workspace.");
      }),
    );
  });
  let closed = false;

  return () => {
    if (closed) return;
    closed = true;

    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
    shells.close();
  };
}
