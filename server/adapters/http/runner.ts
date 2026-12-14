import { previewResource } from "./tunnels.ts";
import { workspaceDocument } from "./documents.ts";
import { runnerTerminals } from "./terminals.ts";
import { discover } from "../agents/discovery.ts";
import { listSkills } from "../agents/skills.ts";
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Schema } from "effect";
import type { RunService } from "../../features/runs/service.ts";
import { git } from "../workspace.ts";
import { explain } from "../../domain/errors.ts";
import { terminals } from "../terminal.ts";
import { hostedRuns } from "../../features/runner/hosted.ts";
import type { Uploads } from "../uploads.ts";
import type { Attachment } from "../../../shared/uploads.ts";
import { RunnerRequest, Transfer } from "../../../shared/runner.ts";

// Only expose configured checkouts and runs started via this API. This is a
// separate listener from the desktop server, with no workspace or settings API.
export function runnerHost(
  engine: Pick<
    RunService,
    | "store"
    | "act"
    | "handle"
    | "steering"
    | "streams"
    | "permissions"
    | "sessions"
  >,
  paths: Record<string, string>,
  secret: string,
  bedrock: boolean,
  storage: Uploads,
  allowFullAccess = false,
  allowTerminal = false,
  home?: string,
  workspace = false,
) {
  if (!/^[!-~]{32,512}$/.test(secret))
    throw Error("Use a runner token with at least 32 non-space characters.");
  const auth = Buffer.from("Bearer " + secret);

  const shells = allowTerminal ? terminals(engine.store) : undefined;

  const { handle, scope, registered } = hostedRuns(
    engine,
    paths,
    bedrock,
    (path) => git(path, "rev-parse", "HEAD").trim(),
    storage.verify,
    allowFullAccess,
    (project, id, provider) =>
      listSkills(engine.store.state(), project, id, provider, home),
    allowTerminal,
    (refresh, acp) =>
      discover(engine.store.state().providers, refresh, home, acp),
    workspace,
    shells,
  );

  function prune() {
    try {
      storage.prune(engine.store.state().runs);
    } catch (error) {
      console.warn("Could not clean up expired runner uploads", explain(error));
    }
  }

  prune();

  const server = createServer(
    { requestTimeout: 30 * 60 * 1000 },
    async (req, res) => {
      const send = (
        status: number,
        result:
          | Awaited<ReturnType<typeof previewResource>>
          | string
          | Attachment
          | Awaited<ReturnType<typeof handle>>,
      ) => {
        res.writeHead(status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(result));
      };

      const upload = req.url === "/v1/upload";
      const supplied = Buffer.from(req.headers.authorization ?? "");

      if (
        req.method !== "POST" ||
        (!upload && req.url !== "/v1/run") ||
        req.headers.origin ||
        req.headers["content-type"] !==
          (upload ? "application/octet-stream" : "application/json") ||
        supplied.length !== auth.length ||
        !timingSafeEqual(supplied, auth)
      )
        return send(403, "Runner authentication failed.");

      try {
        if (upload) {
          const header = String(req.headers["x-factory-transfer"] ?? "");

          const meta = Schema.decodeUnknownSync(Transfer)(
            JSON.parse(Buffer.from(header, "base64url").toString("utf8")),
          );

          const owner = scope(meta.project, meta.id);

          const file = await storage.save(
            req,
            meta.name,
            Number(req.headers["content-length"]),
            owner,
          );

          return send(200, file);
        }

        let size = 0;
        const chunks: Buffer[] = [];

        for await (const part of req) {
          size += part.length;

          if (size > 36 * 1024 * 1024) return send(413, "Request too large.");
          chunks.push(part);
        }

        const command = Schema.decodeUnknownSync(RunnerRequest)(
          JSON.parse(Buffer.concat(chunks).toString()),
        );

        if (RunnerRequest.isAnyOf(["Preview", "Document"])(command)) {
          scope(command.project, command.id);
          const run = engine.store.get(command.id);

          if (!workspace || !run.paired || run.archived)
            throw Error("Runner preview disabled.");

          if (RunnerRequest.guards.Document(command))
            return workspaceDocument(run, command, res);

          return send(
            200,
            await previewResource(
              command.port,
              command.path,
              process.env.FACTORY_CODE_PREVIEW_PORTS ?? "",
            ),
          );
        }

        send(200, await handle(command));
      } catch (error) {
        send(400, explain(error).slice(0, 400));
      }
    },
  );

  const timer = setInterval(prune, 3600000);
  timer.unref();
  server.once("close", () => clearInterval(timer));

  const shutdownTerminals = allowTerminal
    ? runnerTerminals(
        server,
        engine.store,
        scope,
        (supplied) =>
          supplied.length === auth.length && timingSafeEqual(supplied, auth),
        shells,
      )
    : () => undefined;

  server.once("close", shutdownTerminals);

  return Object.assign(server, { shutdownTerminals, registered });
}
