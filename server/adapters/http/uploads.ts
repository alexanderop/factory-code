import { createReadStream } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Uploads } from "../uploads.ts";

function range(header: string, size: number) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);

  if (!m || (!m[1] && !m[2])) return;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;

  if (start >= size || end < start) return;

  return { start, end };
}

export async function uploadRequest(
  req: IncomingMessage,
  res: ServerResponse,
  origin: string,
  uploads: Uploads,
) {
  const url = req.url ?? "";
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; sandbox; frame-ancestors 'none'",
  );

  if (url === "/api/uploads" && req.method === "POST") {
    if (
      req.headers.origin !== origin ||
      req.headers["x-factory-code"] !== "1" ||
      req.headers["content-type"] !== "application/octet-stream"
    ) {
      res.writeHead(403);

      return res.end();
    }

    const filename = req.headers["x-file-name"];

    if (!filename || Array.isArray(filename)) throw Error("Choose a filename.");

    const file = await uploads.save(
      req,
      decodeURIComponent(filename),
      Number(req.headers["content-length"]),
    );

    res.writeHead(201, { "Content-Type": "application/json" });

    return res.end(JSON.stringify(file));
  }

  const link = /^\/api\/uploads\/([a-f0-9-]+)(\/download)?$/.exec(url);

  if (!link || !["GET", "HEAD"].includes(req.method ?? "")) {
    res.writeHead(404);

    return res.end();
  }

  const { file, path } = uploads.read(link[1]);
  const { size, type, name } = file;
  const inline = !link[2] && /^(image|video|audio)\//.test(type);
  res.setHeader(
    "Content-Disposition",
    (inline ? "inline" : "attachment") +
      "; filename*=UTF-8''" +
      encodeURIComponent(name).replace(
        /['()*]/g,
        (c) => "%" + c.charCodeAt(0).toString(16),
      ),
  );
  res.setHeader("Content-Type", type);
  res.setHeader("Accept-Ranges", "bytes");
  const part = req.headers.range ? range(req.headers.range, size) : undefined;

  if (req.headers.range && !part) {
    res.writeHead(416, { "Content-Range": "bytes */" + size });

    return res.end();
  }

  if (part)
    res.setHeader(
      "Content-Range",
      "bytes " + part.start + "-" + part.end + "/" + size,
    );
  res.writeHead(part ? 206 : 200, {
    "Content-Length": part ? part.end - part.start + 1 : size,
  });

  if (req.method === "HEAD" || size === 0) return res.end();
  const stream = createReadStream(path, part);
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}
