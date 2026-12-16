import { createServer, type Server } from "node:http";
import { Predicate } from "effect";
import type { RunService } from "../../features/runs/service.ts";
import type { Connected, Row } from "../../../shared/connected.ts";

export async function previewResource(
  port: number,
  path: string,
  allowed: string,
) {
  if (
    !allowed.split(",").includes(String(port)) ||
    port < 1024 ||
    port > 65535 ||
    !path.startsWith("/") ||
    path.length > 8000
  )
    throw Error("Choose an allowed runner preview port.");
  const origin = "http://127.0.0.1:" + port;
  const url = new URL(path, origin);

  if (url.origin !== origin || url.username || url.password)
    throw Error("Invalid preview path.");

  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { "User-Agent": "FactoryCodePreview" },
  });

  const chunks: Buffer[] = [];
  let size = 0;

  if (response.body)
    for await (const chunk of response.body) {
      size += chunk.byteLength;

      if (size > 6000000) throw Error("Preview asset too large.");
      chunks.push(Buffer.from(chunk));
    }

  return {
    status: response.status,
    mime: response.headers.get("content-type") ?? "application/octet-stream",
    body: Buffer.concat(chunks).toString("base64"),
  };
}

export function tunnels(resource: RunService["runnerPreview"]) {
  const open = new Map<string, { url: string; server: Server }>();

  // A close must invalidate opens that are still probing or binding.
  const pending = new Map<string, Set<symbol>>();

  function dispose(id: string) {
    const slot = open.get(id);
    slot?.server.close();
    slot?.server.closeAllConnections();
    open.delete(id);
  }

  function close(id: string) {
    pending.delete(id);
    dispose(id);
  }

  async function manage(
    action: Extract<Connected, { _tag: "Tunnel" | "CloseTunnel" }>,
  ): Promise<Row[]> {
    const { id } = action;

    if (!("port" in action)) {
      close(id);

      return [{ title: "Tunnel closed", detail: "" }];
    }

    const ticket = Symbol();
    const waiting = pending.get(id) ?? new Set<symbol>();
    pending.set(id, waiting);
    waiting.add(ticket);

    try {
      await resource(id, action.port, "/");

      const server = createServer(async (req, res) => {
        if (
          req.headers.host !== "127.0.0.1:" + req.socket.localPort ||
          req.method !== "GET" ||
          req.headers["sec-fetch-site"] === "cross-site" ||
          (req.headers.origin &&
            req.headers.origin !== "http://" + req.headers.host)
        ) {
          res.writeHead(403);

          return res.end();
        }

        try {
          const reply = await resource(id, action.port, req.url ?? "/");
          res.writeHead(reply.status, {
            "Content-Type": reply.mime,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Security-Policy":
              "frame-ancestors 'none'; worker-src 'none'",
          });
          res.end(Buffer.from(reply.body, "base64"));
        } catch {
          res.writeHead(502);
          res.end("Runner preview unavailable.");
        }
      });

      await new Promise<void>((ok, fail) => {
        server.once("error", fail);
        server.listen(0, "127.0.0.1", ok);
      });
      const addr = server.address();

      if (!addr || Predicate.isString(addr)) throw Error("Cannot open tunnel.");
      const url = "http://127.0.0.1:" + addr.port;

      if (pending.get(id) !== waiting) {
        server.close();
        throw Error("Tunnel opening cancelled.");
      }

      dispose(id);
      open.set(id, { url, server });

      const timer = setTimeout(() => {
        if (open.get(id)?.server === server) close(id);
      }, 3600000);

      timer.unref();
      server.once("close", () => clearTimeout(timer));

      return [
        {
          title: "Runner port " + action.port,
          detail:
            "Open the browser in this thread and choose " +
            url +
            ". GET requests only. Expires in one hour.",
        },
      ];
    } finally {
      waiting.delete(ticket);

      if (!waiting.size && pending.get(id) === waiting) pending.delete(id);
    }
  }

  return {
    manage,
    urls: (id: string) => {
      const slot = open.get(id);

      return slot ? [slot.url] : [];
    },
    stop: () => {
      pending.clear();

      for (const id of open.keys()) close(id);
    },
  };
}
