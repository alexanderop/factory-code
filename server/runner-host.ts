import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Schema } from "effect";
import type { Engine } from "./engine.ts";
import { git, explain } from "./workspace.ts";
import { RunnerRequest, fingerprint, validAlias } from "./runner-protocol.ts";
import type { RemoteInfo } from "../src/contracts.ts";

// Only expose configured checkouts and runs started via this API. This is a
// separate listener from the desktop server, with no workspace or settings API.
export function runnerHost(
  engine: Engine["Service"],
  paths: Record<string, string>,
  secret: string,
  bedrock: boolean,
) {
  if (!/^[!-~]{32,512}$/.test(secret))
    throw Error("Use a runner token with at least 32 non-space characters.");
  const auth = Buffer.from("Bearer " + secret);
  const projects = new Map<string, string>();
  for (const [alias, path] of Object.entries(paths)) {
    if (!validAlias(alias)) throw Error("Invalid checkout alias.");
    const id = engine.act({ _tag: "Add", path });
    projects.set(alias, id);
  }
  if (!projects.size) throw Error("Configure at least one checkout.");
  function describe(alias: string, id: string): RemoteInfo {
    engine.act({ _tag: "Refresh", id });
    const state = engine.store.state();
    const p = state.projects.find((p) => p.id === id)!;
    if (p.problem) throw Error(p.problem);
    const f = p.factory;
    const missing = f?.workers.find(
      (w) => !state.providers.includes(w.provider),
    );
    return {
      project: alias,
      branch: p.branch,
      head: git(p.path, "rev-parse", "HEAD").trim(),
      revision: p.revision,
      factory: f?.name ?? "",
      fingerprint: fingerprint(f),
      warning:
        f?.warning || (missing ? "Missing CLI for " + missing.provider : ""),
      agents: state.providers,
      modelAccess: bedrock
        ? "Claude Code via Amazon Bedrock"
        : "Runner CLI settings",
      instructionSource: p.instructionSource ?? "",
    };
  }
  function handle(request: RunnerRequest) {
    const project = projects.get(request.project);
    if (!project) throw Error("Checkout not registered on this runner.");
    if (request._tag === "Inspect") return describe(request.project, project);
    const { id } = request;
    if (!/^remote-[a-f0-9-]{36}$/.test(id)) throw Error("Invalid run ID.");
    if (request._tag === "Start") {
      if (engine.store.state().runs.some((r) => r.id === id))
        throw Error("Run already submitted.");
      const current = describe(request.project, project);
      if (
        request.head !== current.head ||
        request.revision !== current.revision
      )
        throw Error("Remote checkout changed. Review it again.");
      if (request.provider === "example") throw Error("Choose a live agent.");
      engine.act(
        {
          _tag: "Start",
          project,
          revision: current.revision,
          from: "",
          prompt: request.prompt,
          direct: request.direct,
          provider: request.provider,
          model: request.model,
        },
        id,
      );
    } else {
      if (engine.store.get(id).project !== project)
        throw Error("Run belongs to another checkout.");
      if (request._tag === "Stop") engine.act({ _tag: "Stop", id });
      if (request._tag === "Answer")
        engine.act({
          _tag: "Answer",
          id,
          version: request.version,
          approve: request.approve,
          note: request.note,
        });
    }
    const run = engine.store.get(id);
    // No remote worktree paths, local instruction snapshots or edit proposals.
    return {
      ...run,
      cwd: "",
      instructions: "",
      entries: run.entries.map(({ proposal, ...entry }) => entry),
    };
  }
  return createServer(async (req, res) => {
    const send = (status: number, result: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(result));
    };
    const supplied = Buffer.from(req.headers.authorization ?? "");
    if (
      req.method !== "POST" ||
      req.url !== "/v1/run" ||
      req.headers.origin ||
      req.headers["content-type"] !== "application/json" ||
      supplied.length !== auth.length ||
      !timingSafeEqual(supplied, auth)
    )
      return send(403, "Runner authentication failed.");
    try {
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const part of req) {
        size += part.length;
        if (size > 128000) return send(413, "Request too large.");
        chunks.push(part);
      }
      const command = Schema.decodeUnknownSync(RunnerRequest)(
        JSON.parse(Buffer.concat(chunks).toString()),
      );
      send(200, handle(command));
    } catch (error) {
      send(400, explain(error).slice(0, 400));
    }
  });
}
