import type { Server } from "node:http";
import { Schema as S } from "effect";
import { WebSocketServer, WebSocket } from "ws";
import {
  TerminalAction,
  TerminalReply,
  terminalProtocol,
} from "../../../shared/terminal.ts";
import type { terminals } from "../terminal.ts";
import { explain } from "../../domain/errors.ts";

const decode = S.decodeSync(S.fromJsonString(TerminalAction));

type Shells = ReturnType<typeof terminals>;

// Long-lived HTTP response bodies compete with the workspace event stream,
// uploads and other tabs. Each visible pane uses one duplex socket instead.
export function terminalSockets(server: Server, shells: Shells) {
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
      connect(connection, shells),
    );
  });

  return () => {
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
  };
}

function connect(socket: WebSocket, shells: Shells) {
  let binding:
    | { id: string; slot: string; session: string; detach: () => void }
    | undefined;

  const timeout = setTimeout(() => socket.terminate(), 15000);
  socket.on("error", () => socket.terminate());
  socket.once("close", () => {
    clearTimeout(timeout);
    binding?.detach();
  });
  socket.on("message", (data, binary) => {
    if (socket.readyState !== WebSocket.OPEN) return;

    try {
      if (binary) throw Error("Unexpected terminal data.");
      const action = decode(data.toString());

      if (TerminalAction.guards.Attach(action)) {
        if (binding || action.workspace === undefined)
          throw Error("Invalid terminal attachment.");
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
