import { ArchiveError, type Catalog } from "./catalog.ts";
import { decode, Locked } from "./decode.ts";
import type { Request, Reply } from "./protocol.ts";

async function format(blob: Blob, path: string) {
  const head = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);

  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return "image/png";

  if (starts(255, 216, 255)) return "image/jpeg";
  const sample = new TextDecoder().decode(head);

  if (/^GIF8[79]a/.test(sample)) return "image/gif";

  if (/^RIFF[\s\S]{4}WEBP/.test(sample)) return "image/webp";

  if (/\.svg$/i.test(path) && /<svg[\s>]/i.test(sample)) return "image/svg+xml";

  if (!head.includes(0)) {
    try {
      const data = new Uint8Array(await blob.arrayBuffer());

      if (!data.includes(0)) {
        new TextDecoder("utf-8", { fatal: true }).decode(data);

        return "text/plain";
      }
    } catch {
      return "";
    }
  }

  return "";
}

let files: Catalog | undefined;

async function respond(request: Request): Promise<Reply> {
  const { id } = request;

  try {
    if ("blob" in request) {
      files = await decode(request.name, request.blob);

      return { id, ...files.list() };
    }

    if (!files) throw new ArchiveError("Reopen the archive.");
    const blob = await files.read(request.path, request.password);

    return { id, blob, mime: await format(blob, request.path) };
  } catch (error) {
    return {
      id,
      locked: error instanceof Locked,
      error:
        error instanceof ArchiveError
          ? error.message
          : "blob" in request
            ? "Could not open this archive. The file may be incomplete or unsupported."
            : "Could not read this entry. Its data may be damaged or unsupported.",
    };
  }
}

self.onmessage = (event: MessageEvent<Request>) => {
  void respond(event.data).then((result) => self.postMessage(result));
};
