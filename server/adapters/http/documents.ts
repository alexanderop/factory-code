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
