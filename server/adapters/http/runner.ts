import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Schema } from "effect";
import type { RunService } from "../../features/runs/service.ts";
import { git } from "../workspace.ts";
import { explain } from "../../domain/errors.ts";
import { hostedRuns } from "../../features/runner/hosted.ts";
import { RunnerRequest } from "../../../shared/runner.ts";

// Only expose configured checkouts and runs started via this API. This is a
// separate listener from the desktop server, with no workspace or settings API.
export function runnerHost(
  engine: Pick<RunService, "store" | "act">,
  paths: Record<string, string>,
  secret: string,
  bedrock: boolean,
) {
  if (!/^[!-~]{32,512}$/.test(secret))
    throw Error("Use a runner token with at least 32 non-space characters.");
  const auth = Buffer.from("Bearer " + secret);

  const handle = hostedRuns(engine, paths, bedrock, (path) =>
    git(path, "rev-parse", "HEAD").trim(),
  );

  return createServer(async (req, res) => {
    const send = (
      status: number,
      result: string | ReturnType<typeof handle>,
    ) => {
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
