import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { join, extname } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { headerMatches } from "../../shared/documentKinds.ts";
import { Schema } from "effect";
import {
  Attachment,
  attachmentProblem,
  uploadLimit,
  type Attachments,
} from "../../shared/uploads.ts";
import type { Run } from "../../shared/contracts.ts";

const validId =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const decode = Schema.decodeUnknownSync(Attachment);
const binary = "application/octet-stream";
const day = 24 * 60 * 60 * 1000;

async function identify(path: string, name: string) {
  const file = await open(path, "r");

  try {
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await file.read(buffer);
    const head = buffer.subarray(0, bytesRead);
    const hex = head.toString("hex", 0, 12);
    const type = head.toString("latin1", 0, 12);

    if (hex.startsWith("89504e470d0a1a0a")) return "image/png";

    if (hex.startsWith("ffd8ff")) return "image/jpeg";

    if (/^GIF8[79]a/.test(type)) return "image/gif";

    if (type.startsWith("RIFF") && type.endsWith("WEBP")) return "image/webp";

    if (type.startsWith("RIFF") && type.endsWith("WAVE")) return "audio/wav";

    if (type.startsWith("OggS"))
      return /\.ogv$/i.test(name) ? "video/ogg" : "audio/ogg";

    if (hex.startsWith("1a45dfa3"))
      return /\.weba$/i.test(name) ? "audio/webm" : "video/webm";

    if (type.slice(4, 8) === "ftyp") {
      if (/^(hei[cfmsx]|mif1)/i.test(type.slice(8))) return "image/heic";

      if (type.endsWith("avif")) return "image/avif";

      return /\.m4a$/i.test(name) ? "audio/mp4" : "video/mp4";
    }

    if (type.startsWith("ID3") || /^ff[ef]/.test(hex)) return "audio/mpeg";

    if (type.startsWith("%PDF-")) return "application/pdf";

    if (headerMatches("sqlite", head)) return "application/vnd.sqlite3";

    if (head.includes(0)) return binary;

    try {
      new TextDecoder("utf-8", { fatal: true }).decode(head, {
        stream: bytesRead === buffer.length,
      });

      return "text/plain";
    } catch {
      return binary;
    }
  } finally {
    await file.close();
  }
}

function payload(folder: string, name: string) {
  const suffix = extname(name);

  return join(
    folder,
    "file" + (/^\.[a-z0-9]{1,14}$/i.test(suffix) ? suffix : ""),
  );
}

function regular(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });

  if (!stat?.isFile() || stat.nlink !== 1)
    throw Error("Attachment unavailable. Attach the file again.");

  return stat;
}

export function uploads(home: string) {
  const root = join(home, "uploads");

  function directory(id: string) {
    if (!validId.test(id)) throw Error("Invalid attachment identifier.");
    const dir = join(root, id);

    if (
      !lstatSync(root, { throwIfNoEntry: false })?.isDirectory() ||
      !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()
    )
      throw Error("Attachment expired or missing. Attach the file again.");

    return dir;
  }

  function read(id: string) {
    const dir = directory(id);
    const manifest = join(dir, "meta.json");

    if (regular(manifest).size > 4096)
      throw Error("Invalid attachment metadata.");
    const file = decode(JSON.parse(readFileSync(manifest, "utf8")));
    const path = payload(dir, file.name);

    if (file.id !== id || regular(path).size !== file.size)
      throw Error("Attachment changed. Attach the file again.");

    return { file, path };
  }

  function verify(items: Attachments, scope?: string) {
    const problem = attachmentProblem(items);

    if (problem) throw Error(problem);

    return items.map((item) => {
      const { file, path } = read(item.id);

      if (scope) {
        const owner = join(directory(item.id), "owner");

        if (regular(owner).size > 512 || readFileSync(owner, "utf8") !== scope)
          throw Error("File belongs to a different runner thread.");
      }

      if (
        file.name !== item.name ||
        file.type !== item.type ||
        file.size !== item.size
      )
        throw Error("Attachment details changed. Attach the file again.");

      return path;
    });
  }

  async function save(
    source: AsyncIterable<Uint8Array>,
    name: string,
    size: number,
    scope?: string,
  ) {
    if (
      !name.trim() ||
      Buffer.byteLength(name) > 255 ||
      /[\p{Cc}\p{Cf}\\/]/u.test(name) ||
      name === "." ||
      name === ".."
    )
      throw Error("Choose a valid attachment name.");

    if (!Number.isSafeInteger(size) || size < 0 || size > uploadLimit)
      throw Error("Attach files up to 2 GiB each.");
    mkdirSync(root, { recursive: true, mode: 0o700 });

    if (!lstatSync(root).isDirectory()) throw Error("Invalid upload folder.");
    const id = crypto.randomUUID();
    const dir = join(root, id);
    mkdirSync(dir, { mode: 0o700 });

    try {
      let bytes = 0;

      async function* bounded() {
        for await (const chunk of source) {
          bytes += chunk.byteLength;

          if (bytes > size) throw Error("Upload exceeds declared length.");
          yield chunk;
        }

        if (bytes !== size) throw Error("Incomplete upload.");
      }

      const path = payload(dir, name);
      const output = await open(path, "wx", 0o600);

      try {
        await output.writeFile(bounded());
      } finally {
        await output.close();
      }

      let type = await identify(path, name);

      if (type === "image/heic" && process.platform === "darwin") {
        const jpeg = name.replace(/\.[^.]*$/, "") + ".jpg";
        const converted = payload(dir, jpeg);

        if (path === converted) throw Error("Choose a HEIC or HEIF filename.");
        await promisify(execFile)(
          "/usr/bin/sips",
          ["-s", "format", "jpeg", "-Z", "4096", path, "--out", converted],
          { timeout: 30000 },
        );
        rmSync(path);
        name = jpeg;
        bytes = regular(converted).size;
        type = await identify(converted, name);

        if (type !== "image/jpeg") throw Error("Could not convert this photo.");
      }

      const file = { id, name, type, size: bytes };
      const problem = attachmentProblem([file]);

      if (problem) throw Error(problem);
      writeFileSync(join(dir, "meta.json"), JSON.stringify(file), {
        flag: "wx",
        mode: 0o600,
      });

      if (scope)
        writeFileSync(join(dir, "owner"), scope, { flag: "wx", mode: 0o600 });

      return file;
    } catch (error) {
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  }

  function prune(runs: readonly Run[], now = Date.now()) {
    if (!existsSync(root) || !lstatSync(root).isDirectory()) return;
    const keep = new Set<string>();

    for (const run of runs) {
      for (const item of run.rewindDraft?.attachments ?? []) keep.add(item.id);

      for (const entry of run.entries)
        for (const item of entry.attachments ?? []) keep.add(item.id);

      for (const turn of run.queue?.items ?? [])
        for (const item of turn.attachments ?? []) keep.add(item.id);
    }

    for (const id of readdirSync(root)) {
      if (!validId.test(id) || keep.has(id)) continue;
      const path = join(root, id);
      const stat = lstatSync(path, { throwIfNoEntry: false });

      if (stat?.isDirectory() && stat.mtimeMs < now - day)
        rmSync(path, { recursive: true, force: true });
    }
  }

  return { save, verify, read, prune };
}

export type Uploads = ReturnType<typeof uploads>;
