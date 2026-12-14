import { once } from "node:events";
import type { Connection } from "../../ports.ts";
import { RunnerRequest } from "../../../shared/runner.ts";
import { documentLimit } from "../../../shared/documents.ts";
import { runnerConnection } from "../runner-client.ts";
import type { ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { type WorkspaceDocument } from "../../../shared/documents.ts";
import type { Run } from "../../../shared/contracts.ts";
import { openDocument } from "../files.ts";

const assets = fileURLToPath(new URL("../", import.meta.resolve("pdfjs-dist")));

// PDF.js needs local CMaps, standard fonts and image codecs. Limit requests
// to the package's data directories and its non-WASM image decoders.
export function pdfResource(url: string, res: ServerResponse) {
  const match =
    /^\/pdf-data\/(cmaps\/[\w-]+\.bcmap|standard_fonts\/[\w-]+\.(?:pfb|ttf)|wasm\/(?:openjpeg|jbig2)_nowasm_fallback\.js)$/.exec(
      url,
    );

  if (!match) return false;
  const bytes = readFileSync(resolve(assets, match[1]));
  res.writeHead(200, {
    "Content-Type": url.endsWith(".js")
      ? "text/javascript"
      : "application/octet-stream",
  });
  res.end(bytes);

  return true;
}

export function workspaceDocument(
  run: Run,
  request: WorkspaceDocument,
  res: ServerResponse,
) {
  if (run.missing || run.remote || run.cloud || !run.cwd)
    throw Error("Choose a local workspace.");

  if ((run.workspaceVersion ?? "") !== request.version)
    throw Error("The workspace has moved. Reopen this file.");

  const { size, stream, type } = openDocument(
    run.cwd,
    request.path,
    run.folder,
  );

  res.writeHead(200, {
    "Content-Type": type,
    "Content-Disposition": "attachment",
    "Content-Length": size,
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'none'; sandbox; frame-ancestors 'none'",
  });
  res.once("close", () => stream.destroy());
  stream.once("error", () => res.destroy());
  stream.pipe(res);
}

export async function remoteDocument(
  request: WorkspaceDocument,
  env: Connection,
  project: string,
  tokens: ReadonlyMap<string, string>,
  res: ServerResponse,
) {
  const { token, url } = runnerConnection(tokens, env);
  const controller = new AbortController();
  res.once("close", () => controller.abort());

  const response = await fetch(new URL("/v1/run", url), {
    redirect: "error",
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
    body: JSON.stringify(
      RunnerRequest.cases.Document.make({ ...request, project }),
    ),
  });

  const mime = response.headers.get("content-type");
  const size = Number(response.headers.get("content-length"));

  if (
    !response.ok ||
    !response.body ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > documentLimit ||
    !["application/pdf", "application/octet-stream"].includes(mime ?? "")
  ) {
    controller.abort();
    throw Error("Runner document unavailable. Check the file and workspace.");
  }

  res.writeHead(200, {
    "Content-Type": mime!,
    "Content-Disposition": "attachment",
    "Content-Length": size,
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'none'; sandbox; frame-ancestors 'none'",
  });

  try {
    let total = 0;

    for await (const part of response.body) {
      total += part.length;

      if (total > size) throw Error("Document size changed.");

      if (!res.write(part))
        await once(res, "drain", { signal: controller.signal });
    }

    if (total !== size) throw Error("Document incomplete.");
    res.end();
  } catch {
    res.destroy();
  }
}
