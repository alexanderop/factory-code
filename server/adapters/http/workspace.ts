import { listSkills } from "../agents/skills.ts";
import { readScripts } from "../projects/actions.ts";
import {
  ProjectRequest,
  type ProjectReply,
} from "../../../shared/projectActions.ts";
import type { ReplyPreview } from "../../../shared/streaming.ts";
import type { RunnerTransfers } from "../../../shared/uploads.ts";
import { discover } from "../agents/discovery.ts";
import { DiscoveryRequest, type Discovery } from "../../../shared/models.ts";
import { WorkspaceDocument } from "../../../shared/documents.ts";
import { pdfResource, workspaceDocument } from "./documents.ts";
import { reconcilePulls } from "../../features/runs/linkedPulls.ts";
import { pullRequest } from "../pulls.ts";
import { PullRequest, type PullReply } from "../../../shared/pulls.ts";
import { lookupContext } from "../context.ts";
import { ContextRequest, type ContextResult } from "../../../shared/context.ts";
import { createServer, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { resolve, extname } from "node:path";
import { Schema } from "effect";
import type { BrowserHost } from "../browser/host.ts";
import {
  BrowserAction,
  BrowserRequest,
  type BrowserReply,
} from "../../../shared/browser.ts";
import type { Uploads } from "../uploads.ts";
import { uploadRequest } from "./uploads.ts";
import { terminals } from "../terminal.ts";
import {
  TerminalAction,
  type RunningShells,
} from "../../../shared/terminal.ts";
import { Action, type Reply } from "../../../shared/contracts.ts";
import type { RunService } from "../../features/runs/service.ts";
import { documentFor, policy } from "./html.ts";
import { explain } from "../../domain/errors.ts";

const types = new Map(
  Object.entries({
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".wasm": "application/wasm",
    ".css": "text/css",
    ".html": "text/html",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  }),
);

export function listener(
  engine: Pick<
    RunService,
    | "store"
    | "handle"
    | "streams"
    | "steering"
    | "runnerSkills"
    | "transfers"
    | "actions"
    | "permissions"
  >,
  browsers: BrowserHost,
  uploads: Uploads,
  shells = terminals(engine.store),
) {
  const { store } = engine;

  const disconnectActions = engine.actions.connect({
    readScripts,
    runScript: shells.runScript,
    stopOnSettle: shells.stopOnSettle,
  });

  function prune() {
    try {
      uploads.prune(store.state().runs);
    } catch (error) {
      console.warn("Could not clean up expired uploads", explain(error));
    }
  }

  prune();
  const cleanupTimer = setInterval(prune, 3600000);
  cleanupTimer.unref();

  const cleanup = store.subscribe(() =>
    browsers.forgetMissing(new Set(store.state().runs.map((r) => r.id))),
  );

  const send = (
    res: ServerResponse,
    data:
      | string
      | typeof Reply.Type
      | BrowserReply
      | ContextResult
      | PullReply
      | Discovery
      | ProjectReply,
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
      req.headers["user-agent"]?.includes("FactoryCodePreview") ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return send(res, "Forbidden", 403);
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' ws://" +
        host +
        "; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const url = req.url ?? "/";

    try {
      if (req.method === "GET" && pdfResource(url, res)) return;

      if (url === "/api/uploads" || url.startsWith("/api/uploads/"))
        return await uploadRequest(req, res, origin, uploads);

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
          res.write(
            "data: " +
              JSON.stringify({
                ...store.state(),
                steering: engine.steering.snapshot(),
                approvals: engine.permissions.snapshot(),
              }) +
              "\n\n",
          );

        const unsubscribe = store.subscribe(push);
        const stopSteering = engine.steering.subscribe(push);
        const stopApprovals = engine.permissions.subscribe(push);
        push();

        const emit = (
          event: "transfers" | "reply" | "shells",
          value: ReplyPreview | RunnerTransfers | RunningShells,
        ) => {
          if (res.writableLength > 2 * 1024 * 1024) {
            res.destroy();

            return;
          }

          res.write(
            "event: " + event + "\ndata: " + JSON.stringify(value) + "\n\n",
          );
        };

        const stopShells = shells.subscribe((items) => emit("shells", items));

        const stopReplies = engine.streams.subscribe((frame) =>
          emit("reply", frame),
        );

        const stopTransfers = engine.transfers.subscribe((items) =>
          emit("transfers", items),
        );

        const keep = setInterval(() => res.write(": keepalive\n\n"), 15000);
        res.on("close", () => {
          clearInterval(keep);
          stopApprovals();
          stopSteering();
          stopShells();
          stopReplies();
          stopTransfers();
          unsubscribe();
        });

        return;
      }

      if (
        [
          "/api/cancel-transfer",
          "/api/model-catalog",
          "/api/project-actions",
          "/api/document",
          "/api/pulls",
          "/api/context",
          "/api/action",
          "/api/terminal",
          "/api/browser",
          "/api/agent-browser",
        ].includes(url) &&
        req.method === "POST"
      ) {
        if (
          req.headers.origin !==
            (url === "/api/agent-browser" ? undefined : origin) ||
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

        const data: unknown = JSON.parse(Buffer.concat(buffers).toString());

        if (url === "/api/cancel-transfer") {
          const token = Schema.decodeUnknownSync(Schema.String)(data);

          return engine.transfers.cancel(token)
            ? send(res, "OK")
            : send(
                res,
                "Transfer already ended. Check delivery before retrying.",
                409,
              );
        }

        if (url === "/api/project-actions")
          return send(
            res,
            engine.actions.handle(
              Schema.decodeUnknownSync(ProjectRequest)(data),
            ),
          );

        if (url === "/api/model-catalog") {
          const { refresh } = Schema.decodeUnknownSync(DiscoveryRequest)(data);

          return send(res, await discover(store.state().providers, refresh));
        }

        if (url === "/api/document") {
          const request = Schema.decodeUnknownSync(WorkspaceDocument)(data);

          return workspaceDocument(store.get(request.id), request, res);
        }

        if (url === "/api/pulls") {
          const request = Schema.decodeUnknownSync(PullRequest)(data);

          const reply = await pullRequest(store.state(), request);
          reconcilePulls(store, reply);

          return send(res, reply);
        }

        if (url === "/api/context") {
          const query = Schema.decodeUnknownSync(ContextRequest)(data);

          if (query.source === "skills") {
            const { target, project, thread } = query;

            if (!target) throw Error("Choose a provider.");

            const skills =
              target.environment === "local"
                ? await listSkills(
                    store.state(),
                    project,
                    thread,
                    target.provider,
                  )
                : await engine.runnerSkills(project, thread, target);

            return send(res, { paths: [], pulls: [], text: "", skills });
          }

          return send(res, await lookupContext(store.state(), query));
        }

        if (url === "/api/agent-browser" || url === "/api/browser") {
          const token =
            url === "/api/agent-browser"
              ? (/^Bearer ([a-f0-9-]+)$/.exec(
                  req.headers.authorization ?? "",
                )?.[1] ?? "")
              : undefined;

          const request =
            token === undefined
              ? Schema.decodeUnknownSync(BrowserRequest)(data)
              : {
                  id: browsers.identify(token),
                  action: Schema.decodeUnknownSync(BrowserAction)(data),
                };

          const { id, action } = request;

          if (!id) return send(res, "Browser access expired.", 403);
          const run = store.state().runs.find((item) => item.id === id);

          if (!run?.cwd || run.remote || run.cloud)
            return send(res, "Choose a local worktree.", 403);

          return send(
            res,
            await browsers.handle(id, action, shells.urls(id), token),
          );
        }

        if (url === "/api/terminal") {
          const shell = shells.handle(
            Schema.decodeUnknownSync(TerminalAction)(data),
          );

          if (!shell) return send(res, "OK");
          res.writeHead(200, {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Session": shell.session,
          });
          res.flushHeaders();

          const detach = shell.attach((chunk) => {
            if (chunk === null) res.end();
            else if (res.writableLength > 10 * 1024 * 1024) res.destroy();
            else res.write(chunk);
          });

          res.on("close", detach);

          return;
        }

        const action = Schema.decodeUnknownSync(Action)(data);

        const result = await engine.handle(action, (id) =>
          shells.hasShell(id, true),
        );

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

      // Only the SQLite worker needs to compile the locally bundled database engine.
      if (/^\/assets\/sqliteWorker-[\w-]+\.js$/.test(url))
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        );
      res.setHeader(
        "Content-Type",
        types.get(extname(file)) ?? "application/octet-stream",
      );
      res.end(readFileSync(file));
    } catch (e) {
      send(res, explain(e).slice(0, 800), 400);
    }
  })
    .once("close", () => clearInterval(cleanupTimer))
    .once("close", disconnectActions)
    .once("close", shells.close)
    .once("close", cleanup);
}
