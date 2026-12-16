import {
  BlobReader,
  ZipReader,
  ERR_INVALID_PASSWORD,
  type FileEntry,
} from "@zip.js/zip.js/index-native.js";
import { Inflate } from "pako";
import { createTarDecoder } from "modern-tar";
import {
  documentKind,
  isArchive,
  documentLimit,
  entryLimit,
  headerMatches,
  tarHeader,
} from "../../../shared/documentKinds.ts";
import { ArchiveError, catalog, type Catalog } from "./catalog.ts";

export class Locked extends Error {}

async function unzip(entry: FileEntry, password: string) {
  const chunks: BlobPart[] = [];
  let written = 0;

  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      written += chunk.length;

      if (written > entry.uncompressedSize || written > entryLimit)
        throw new ArchiveError("Invalid archive entry size.");
      chunks.push(chunk.slice());
    },
  });

  try {
    await entry.getData(sink, {
      password,
      checkCrc32: true,
      checkAuthenticationCode: true,
      useWebWorkers: false,
    });
  } catch (error) {
    if (error instanceof Error && error.message === ERR_INVALID_PASSWORD)
      throw new Locked();
    throw error;
  }

  return new Blob(chunks);
}

async function zip(blob: Blob, files: Catalog) {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });

  try {
    for await (const entry of reader.getEntriesGenerator()) {
      files.count();

      if (entry.symlink) {
        files.skip();
        continue;
      }

      files.add(
        entry.filename,
        entry.uncompressedSize,
        entry.lastModDate,
        entry.encrypted,
        entry.directory
          ? null
          : async (password) => {
              if (entry.encrypted && !password) throw new Locked();

              return unzip(entry, password);
            },
      );
    }
  } finally {
    await reader.close();
  }
}

async function inflate(blob: Blob) {
  const limit = Math.min(documentLimit, Math.max(1024 * 1024, blob.size * 200));
  const parts: BlobPart[] = [];
  let size = 0;
  // Browser DecompressionStream rejects some valid concatenated gzip files.
  // Limit actual decoded output across all members before retaining each chunk.
  const decoder = new Inflate({ windowBits: 31 });
  decoder.onData = (chunk) => {
    size += chunk.length;

    if (size > limit)
      throw new ArchiveError("This gzip file exceeds the expansion limit.");
    parts.push(chunk);
  };

  if (
    !decoder.push(new Uint8Array(await blob.arrayBuffer()), true) ||
    decoder.err ||
    !decoder.ended
  )
    throw new ArchiveError("This gzip file is damaged or incomplete.");

  return new Blob(parts);
}

async function tar(blob: Blob, files: Catalog) {
  const reader = blob
    .stream()
    .pipeThrough(createTarDecoder({ strict: true }))
    .getReader();

  try {
    while (true) {
      const next = await reader.read();

      if (next.done) return;
      files.count();
      const { header, body } = next.value;
      const { name, mtime, type, size } = header;

      if (type === "file" && size <= entryLimit) {
        const data = await new Response(body).blob();
        files.add(name, size, mtime, false, async () => data);
        continue;
      }

      await body.cancel();

      if (type === "directory") files.add(name, 0, mtime, false, null);
      else if (type === "link") files.link(name, header.linkname ?? "");
      else if (type === "file")
        files.add(name, size, mtime, false, async () => {
          throw new ArchiveError("File too large.");
        });
      else files.skip();
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function decode(name: string, blob: Blob) {
  const files = catalog();
  const kind = documentKind(name);

  if (blob.size > documentLimit)
    throw new ArchiveError("Archive previews support up to 64 MiB.");
  const header = new Uint8Array(await blob.slice(0, 512).arrayBuffer());

  if (!kind || !isArchive(name) || !headerMatches(kind, header))
    throw new ArchiveError("Invalid archive header.");

  if (kind === "zip") await zip(blob, files);
  else if (kind === "tar") await tar(blob, files);
  else {
    const content = await inflate(blob);
    const first = new Uint8Array(await content.slice(0, 512).arrayBuffer());

    if (
      /\.(tar\.gz|tgz)$/i.test(name) ||
      (tarHeader(first) && first.some((b) => b !== 0))
    )
      await tar(content, files);
    else
      files.add(
        name.split("/").at(-1)?.slice(0, -3) || "contents",
        content.size,
        undefined,
        false,
        async () => content,
      );
  }

  return files;
}
