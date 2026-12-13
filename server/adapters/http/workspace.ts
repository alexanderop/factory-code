import { createServer, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { resolve, extname } from "node:path";
import { Schema } from "effect";
import { Action, type Reply } from "../../../shared/contracts.ts";
import type { RunService } from "../../features/runs/service.ts";
import { documentFor, policy } from "./html.ts";
import { explain } from "../../domain/errors.ts";

const types = new Map(
  Object.entries({
    ".js": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  }),
);

export function listener(engine: Pick<RunService, "store" | "handle">) {
  const { store } = engine;

  const send = (
    res: ServerResponse,
    data: string | typeof Reply.Type,
    status = 200,
  ) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  };

  return createServer(async (req, res) => {
    const host = "127.0.0.1:" + req.socket.localPort;
    const origin = "http://" + host;

    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return send(res, "Forbidden", 403);
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const url = req.url ?? "/";

    try {
      const preview = /^\/api\/html\/((?:remote-)?[a-f0-9-]+)\/(\d+)$/.exec(
        url,
      );

      if (preview && req.method === "GET") {
        const card = store.get(preview[1]).entries[Number(preview[2])]?.card;

        if (!card) return send(res, "Missing preview", 404);
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy": policy,
        });

        return res.end(documentFor(card.html));
      }

      if (url === "/api/events" && req.method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
        });

        const push = () =>
          res.write("data: " + JSON.stringify(store.state()) + "\n\n");

        const unsubscribe = store.subscribe(push);
        push();
        const keep = setInterval(() => res.write(": keepalive\n\n"), 15000);
        res.on("close", () => {
          clearInterval(keep);
          unsubscribe();
        });

        return;
      }

      if (url === "/api/action" && req.method === "POST") {
        if (
          req.headers.origin !== origin ||
          req.headers["content-type"] !== "application/json" ||
          req.headers["x-factory-code"] !== "1"
        )
          return send(res, "Forbidden", 403);
        let size = 0;
        const buffers: Buffer[] = [];

        for await (const buf of req) {
          size += buf.length;

          if (size > 1600000) return send(res, "Request too large", 413);
          buffers.push(buf);
        }

        const action = Schema.decodeUnknownSync(Action)(
          JSON.parse(Buffer.concat(buffers).toString()),
        );

        const result = await engine.handle(action);

        return send(res, { ...result, state: store.state() });
      }

      if (
        req.method !== "GET" ||
        !/^\/(assets\/[\w.-]+|index\.html|mark\.svg|workflow\.svg)?$/.test(url)
      )
        return send(res, "Not found", 404);

      const file = resolve(
        import.meta.dirname,
        "../../../dist",
        url === "/" ? "index.html" : url.slice(1),
      );

      res.setHeader(
        "Content-Type",
        types.get(extname(file)) ?? "application/octet-stream",
      );
      res.end(readFileSync(file));
    } catch (e) {
      send(res, explain(e).slice(0, 800), 400);
    }
  });
}
