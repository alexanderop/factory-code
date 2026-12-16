import { sandboxCatalog, sandboxTrial } from "../evaluationSandbox.ts";
import { runExamples } from "../evaluationExamples.ts";
import { inspectBenchmarks } from "../projects/benchmarks.ts";
import { evaluationStore } from "../evaluationStore.ts";
import { sketchcastTrial, judgeTrial, imported } from "../evaluationRunner.ts";
import { evaluations } from "../../features/evaluations/service.ts";
import {
  EvalRequest,
  type Catalog as EvaluationCatalog,
} from "../../../shared/evaluations.ts";
import { DesignRequest, type DesignReply } from "../../../shared/design.ts";
import { designJobs } from "../design/service.ts";
import {
  AwsRequest,
  AwsAgentQuery,
  type AwsReply,
} from "../../../shared/aws.ts";
import { localThread } from "../../../shared/linkedPulls.ts";
import type { AwsHost } from "../aws/host.ts";
import {
  FolderQuery,
  type FolderListing,
} from "../../../shared/projectPicker.ts";
import { browseFolders } from "../projects/browse.ts";
import { projectIcons } from "../projects/icon.ts";
import { browserPolicy } from "../../../shared/daily.ts";
import { tunnels } from "./tunnels.ts";
import { relay } from "./relay.ts";
import { Connected, type Report, Pending } from "../../../shared/connected.ts";
import { report } from "../connected.ts";
import { waitForPreview } from "../browser/readiness.ts";
import { accounts, stopLogins } from "../accounts.ts";
import { AccountChange, type AccountView } from "../../../shared/accounts.ts";
import { readTool } from "../toolRecords.ts";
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
import {
  externalMediaFrame,
  pdfResource,
  workspaceDocument,
  remoteDocument,
} from "./documents.ts";
import { IssueRequest, type IssueSnapshot } from "../../../shared/issues.ts";
import { readIssue } from "../issues.ts";
import { reconcilePulls } from "../../features/runs/linkedPulls.ts";
import { pullRequest } from "../pulls.ts";
import { PullRequest, type PullReply } from "../../../shared/pulls.ts";
import { lookupContext } from "../context.ts";
import { ContextRequest, type ContextResult } from "../../../shared/context.ts";
import { hostname } from "node:os";
import { execFileSync } from "node:child_process";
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
  ServersRequest,
  type ListeningServer,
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

function hostName() {
  if (process.platform === "darwin") {
    try {
      return (
        execFileSync("/usr/sbin/scutil", ["--get", "ComputerName"], {
          encoding: "utf8",
          timeout: 1000,
          stdio: ["ignore", "pipe", "ignore"],
        }).trim() || hostname()
      );
    } catch {
      /* A computer name is optional on macOS. */
    }
  }

  return hostname();
}

export function listener(
  engine: Pick<
    RunService,
    | "store"
    | "act"
    | "handle"
    | "streams"
    | "steering"
    | "runnerSkills"
    | "runnerModels"
    | "runnerScript"
    | "runnerPreview"
    | "runnerDocument"
    | "transfers"
    | "actions"
    | "permissions"
  >,
  browsers: BrowserHost,
  uploads: Uploads,
  shells = terminals(engine.store),
  home?: string,
  tokens: ReadonlyMap<string, string> = new Map(),
  aws?: AwsHost,
) {
  const { store } = engine;
  const parent = process.env.FACTORY_CODE_PARENT;

  if (parent && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(parent))
    throw Error("Invalid factory parent origin.");
  const icons = projectIcons();

  function snapshot() {
    const state = store.state();

    return { ...state, projects: icons.withImages(state.projects) };
  }

  const designs = designJobs(store);
  const machine = hostName();

  const benchmarks = home
    ? evaluations(home, engine, {
        benchmarks: inspectBenchmarks,
        evaluationStore,
        runExamples,
        sandboxCatalog,
        sandboxTrial,
        sketchcastTrial,
        judgeTrial,
        imported,
      })
    : undefined;

  const previews = tunnels(engine.runnerPreview);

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

  const cleanup = store.subscribe(() => {
    const state = store.state();

    for (const run of state.runs)
      if (!browserPolicy(state.daily, run).agent) browsers.deny(run.id);
    aws?.prune(
      new Set(state.runs.flatMap((r) => (localThread(r) ? [r.id] : []))),
    );
    browsers.forgetMissing(new Set(state.runs.map((r) => r.id)));
  });

  const send = (
    res: ServerResponse,
    data:
      | string
      | ReturnType<typeof store.state>
      | typeof Reply.Type
      | BrowserReply
      | DesignReply
      | AwsReply
      | EvaluationCatalog
      | ContextResult
      | IssueSnapshot
      | null
      | PullReply
      | Discovery
      | readonly ListeningServer[]
      | AccountView
      | typeof Report.Type
      | FolderListing
      | ProjectReply,
    status = 200,
  ) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  };

  const server: ReturnType<typeof createServer> = createServer(
    async (req, res) => {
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
          "; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      const url = req.url ?? "/";

      try {
        if (
          req.method === "GET" &&
          url.startsWith("/api/external-media?") &&
          req.headers["sec-fetch-dest"] === "iframe" &&
          req.headers["sec-fetch-site"] === "same-origin"
        )
          return externalMediaFrame(url, res);

        if (req.method === "GET" && pdfResource(url, res)) return;

        if (url === "/api/uploads" || url.startsWith("/api/uploads/"))
          return await uploadRequest(req, res, origin, uploads);

        const image = /^\/api\/project-icon\/([^/?]+)(?:\?|$)/.exec(url);

        if (image && req.method === "GET") {
          const id = decodeURIComponent(image[1]);
          const project = store.state().projects.find((p) => p.id === id);
          const icon = project && icons.find(project.path);

          if (!icon) return send(res, "Missing icon", 404);
          const content = readFileSync(icon.file);
          // An SVG opened on its own must not run scripts in this origin.
          res.writeHead(200, {
            "Content-Type": icon.type,
            "Cache-Control": "private, max-age=86400",
            "Content-Security-Policy":
              "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          });

          return res.end(content);
        }

        const version =
          /^\/api\/prototype\/([a-zA-Z0-9_-]+)\/(showcase|proposed|[a-f0-9-]+)$/.exec(
            url,
          );

        if (version && req.method === "GET") {
          const book = store.designBook(version[1]);

          let item: string | undefined;

          if (version[2] === "proposed") item = book.review?.proposal?.showcase;
          else if (version[2] === "showcase") item = book.kit?.showcase;
          else item = book.versions.find((v) => v.id === version[2])?.html;

          if (!item) return send(res, "Missing prototype", 404);
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": policy,
          });

          return res.end(documentFor(item));
        }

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

        if (
          url === "/api/v1/state" &&
          req.method === "GET" &&
          req.headers["x-factory-code"] === "1" &&
          req.headers.origin === origin
        )
          return send(res, snapshot());

        if (url === "/api/events" && req.method === "GET") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
          });

          const push = () =>
            res.write(
              "data: " +
                JSON.stringify({
                  ...snapshot(),
                  machine,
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
            "/api/connected",
            "/api/outbox",
            "/api/cancel-transfer",
            "/api/model-catalog",
            "/api/project-folders",
            "/api/project-actions",
            "/api/document",
            "/api/issue",
            "/api/pulls",
            "/api/context",
            "/api/action",
            "/api/accounts",
            "/api/tool-record",
            "/api/servers",
            "/api/terminal",
            "/api/evaluations",
            "/api/design",
            "/api/dismiss-task",
            "/api/aws",
            "/api/agent-aws",
            "/api/browser",
            "/api/agent-browser",
          ].includes(url) &&
          req.method === "POST"
        ) {
          if (
            req.headers.origin !==
              (url === "/api/agent-browser" || url === "/api/agent-aws"
                ? undefined
                : origin) ||
            req.headers["content-type"] !== "application/json" ||
            req.headers["x-factory-code"] !== "1"
          )
            return send(res, "Forbidden", 403);
          let size = 0;
          const buffers: Buffer[] = [];

          for await (const buf of req) {
            size += buf.length;

            if (size > (url === "/api/action" ? 26 * 1024 * 1024 : 1600000))
              return send(res, "Request too large", 413);
            buffers.push(buf);
          }

          const data: unknown = JSON.parse(Buffer.concat(buffers).toString());

          if (url === "/api/evaluations") {
            if (!benchmarks) return send(res, "Evaluations unavailable.", 403);

            return send(
              res,
              benchmarks.request(Schema.decodeUnknownSync(EvalRequest)(data)),
            );
          }

          if (url === "/api/dismiss-task") {
            store.dismissTask(Schema.decodeUnknownSync(Schema.String)(data));

            return send(res, null);
          }

          if (url === "/api/design") {
            if (!Schema.is(DesignRequest)(data))
              return send(res, "Invalid design request.", 400);

            return send(res, await designs.run(data));
          }

          if (url === "/api/aws" || url === "/api/agent-aws") {
            if (!aws) return send(res, "CloudWatch is unavailable.", 403);
            const controller = new AbortController();
            res.once("close", () => controller.abort());

            if (url === "/api/agent-aws") {
              const token = /^Bearer ([a-f0-9-]+)$/.exec(
                req.headers.authorization ?? "",
              )?.[1];

              if (!token || !Schema.is(AwsAgentQuery)(data))
                return send(res, "Invalid investigation.", 403);

              return send(
                res,
                await aws.agent(
                  token,
                  Schema.decodeUnknownSync(AwsAgentQuery)(data),
                  controller.signal,
                ),
              );
            }

            if (!Schema.is(AwsRequest)(data))
              return send(res, "Check the profile, region and log group.", 400);
            const { id, action } = Schema.decodeUnknownSync(AwsRequest)(data);
            const thread = store.state().runs.find((r) => r.id === id);

            if (!thread || !localThread(thread) || thread.design)
              return send(res, "Choose an active local thread.", 403);

            return send(res, await aws.handle(id, action, controller.signal));
          }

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

          if (url === "/api/connected") {
            const action = Schema.decodeUnknownSync(Connected)(data);

            if (Connected.isAnyOf(["Tunnel", "CloseTunnel"])(action))
              return send(res, await previews.manage(action));

            if (
              Connected.isAnyOf(["Share", "ShareReview", "Pair", "Revoke"])(
                action,
              ) &&
              gateway
            )
              return send(res, gateway.issue(action));

            return send(res, await report(action, engine, home));
          }

          if (url === "/api/outbox") {
            const { action, version } = Schema.decodeUnknownSync(Pending)(data);

            if (
              Action.guards.Start(action) &&
              (!action.from || store.get(action.from).updated !== version)
            )
              throw Error(
                "The conversation changed. Review it and queue a new message.",
              );
            await engine.handle(action, (id) => shells.hasShell(id, true));

            return send(res, "OK");
          }

          if (url === "/api/project-folders") {
            const query = Schema.decodeUnknownSync(FolderQuery)(data);

            return send(
              res,
              await browseFolders(query, store.state().projects),
            );
          }

          if (url === "/api/project-actions") {
            const request = Schema.decodeUnknownSync(ProjectRequest)(data);

            return send(
              res,
              ProjectRequest.guards.Run(request) &&
                store.get(request.thread).remote
                ? await engine.runnerScript(request)
                : engine.actions.handle(request),
            );
          }

          if (url === "/api/model-catalog") {
            const {
              refresh,
              acp,
              environment = "local",
              project = "",
            } = Schema.decodeUnknownSync(DiscoveryRequest)(data);

            const models =
              environment === "local"
                ? await discover(store.state().providers, refresh, home, acp)
                : await engine.runnerModels(project, environment, refresh, acp);

            return send(res, { ...models, environment });
          }

          if (url === "/api/document") {
            const request = Schema.decodeUnknownSync(WorkspaceDocument)(data);

            const run = store.get(request.id);

            if (run.remote) {
              const { env, remote } = engine.runnerDocument(request.id);

              return await remoteDocument(
                request,
                env,
                remote.project,
                tokens,
                res,
              );
            }

            return workspaceDocument(run, request, res);
          }

          if (url === "/api/issue") {
            const request = Schema.decodeUnknownSync(IssueRequest)(data);

            return send(res, await readIssue(store, request));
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
                      home,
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

            if (
              !run ||
              run.cloud ||
              (run.remote ? !run.paired?.workspace || !!token : !run.cwd)
            )
              return send(res, "Choose a local worktree.", 403);

            if (
              (token ||
                (BrowserAction.guards.Access(action) && action.enabled)) &&
              (!browserPolicy(store.state().daily, run).agent || run.remote)
            )
              throw Error("Agent access is disabled here.");

            if (!token && BrowserAction.guards.Open(action)) {
              const state = store.state();

              if (
                state.scripts?.[run.project]?.items.some(
                  (s) => s.previewUrl === action.url,
                )
              )
                await waitForPreview(
                  action.url,
                  state.daily?.projects[run.project]?.previewWait ?? 15,
                );
            }

            return send(
              res,
              await browsers.handle(
                id,
                action,
                run.remote ? previews.urls(id) : shells.urls(id),
                token,
                JSON.stringify([
                  run.project,
                  run.remote?.environment ?? "local",
                ]),
              ),
            );
          }

          if (url === "/api/accounts" && home) {
            if (!Schema.is(AccountChange)(data))
              return send(res, "Invalid account request.", 400);

            return send(
              res,
              accounts(home, Schema.decodeUnknownSync(AccountChange)(data)),
            );
          }

          if (url === "/api/tool-record" && home) {
            const { id, tool } = Schema.decodeUnknownSync(
              Schema.Struct({ id: Schema.String, tool: Schema.String }),
            )(data);

            return send(res, readTool(home, store.get(id), tool));
          }

          if (url === "/api/servers")
            return send(
              res,
              await shells.servers(
                Schema.decodeUnknownSync(ServersRequest)(data),
              ),
            );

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

          return send(res, { ...result, state: snapshot() });
        }

        if (
          req.method !== "GET" ||
          !/^\/(assets\/[\w.-]+|index\.html|mark\.svg|workflow\.svg)?$/.test(
            url,
          )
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

        if (parent && url === "/") {
          const policy = String(res.getHeader("Content-Security-Policy"));
          res.setHeader(
            "Content-Security-Policy",
            policy.replace(
              "frame-ancestors 'none'",
              "frame-ancestors " + parent,
            ),
          );
          res.setHeader("Cache-Control", "no-store");
          res.end(
            readFileSync(file, "utf8").replace(
              "<head>",
              '<head><meta name="factory-parent" content="' + parent + '">',
            ),
          );

          return;
        }

        res.end(readFileSync(file));
      } catch (e) {
        send(res, explain(e).slice(0, 800), 400);
      }
    },
  )
    .once("close", () => clearInterval(cleanupTimer))
    .once("close", () => benchmarks?.close())
    .once("close", designs.close)
    .once("close", disconnectActions)
    .once("close", () => aws?.prune(new Set()))
    .once("close", stopLogins)
    .once("close", shells.close)
    .once("close", previews.stop)
    .once("close", cleanup);

  const gateway = relay(server, store);

  return server;
}
