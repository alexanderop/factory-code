import { Schema as S } from "effect";
import { json, decodeFile, convert } from "./exchange.ts";
import type { Theme } from "./state.ts";

const manifest = S.Struct({
  contributes: S.Struct({
    themes: S.Array(
      S.Struct({
        label: S.optionalKey(S.String),
        id: S.optionalKey(S.String),
        path: S.String,
        uiTheme: S.optionalKey(S.String),
      }),
    ).check(S.isMaxLength(100)),
  }),
});

export const Packs = S.Array(S.Record(S.String, S.String)).check(
  S.isMaxLength(100),
);

// All paths refer to entries in one in-memory package. Never read a path supplied by a theme from the host.
function relative(from: string, path: string) {
  const parts = from.split("/").slice(0, -1);

  if (!path || path.startsWith("/") || /[\\:\0]/.test(path))
    throw Error("Invalid theme path.");

  for (const part of path.split("/")) {
    if (!part || part === ".") continue;

    if (part === "..") {
      if (!parts.pop()) throw Error("Theme path leaves its package.");
    } else parts.push(part);
  }

  return parts.join("/");
}

export function unpack(files: Readonly<Record<string, string>>) {
  function read(path: string) {
    if (!Object.hasOwn(files, path))
      throw Error("Missing theme file in package.");

    return files[path];
  }

  const { themes } = json(
    read("package.json"),
    S.decodeUnknownSync(manifest),
  ).contributes;

  function resolve(
    path: string,
    stack: string[],
  ): ReturnType<typeof decodeFile> {
    if (stack.includes(path) || stack.length >= 10)
      throw Error("Circular or deeply nested theme include.");
    const child = json(read(path), decodeFile);

    if (!child.include) return child;
    const parent = resolve(relative(path, child.include), [...stack, path]);

    return {
      ...parent,
      ...child,
      colors: { ...parent.colors, ...child.colors },
      tokenColors: [
        ...(parent.tokenColors ?? []),
        ...(child.tokenColors ?? []),
      ],
      semanticTokenColors: {
        ...parent.semanticTokenColors,
        ...child.semanticTokenColors,
      },
    };
  }

  const result: Theme[] = [];

  for (const entry of themes) {
    try {
      const data = resolve(relative("", entry.path), []);

      const mode = entry.uiTheme;

      const type =
        mode &&
        (new Map([
          ["vs", "light"],
          ["vs-dark", "dark"],
        ]).get(mode) ??
          mode);

      const name =
        [entry.label, entry.id, data.name].find(
          (n) => n && !n.startsWith("%"),
        ) ??
        entry.path
          .split("/")
          .at(-1)
          ?.replace(/(-color-theme)?\.jsonc?$/i, "")
          .replaceAll("-", " ") ??
        "Imported theme";

      result.push(convert(type ? { ...data, name, type } : { ...data, name }));
    } catch {
      /* A broken variant must not hide working siblings. */
    }
  }

  if (!result.length)
    throw Error(
      "No usable color themes in this extension. Check its files and includes.",
    );

  return result;
}

export async function readVsix(blob: Blob) {
  if (blob.size > 20_000_000) throw Error("Choose a VSIX under 20 MB.");

  const { ZipReader, BlobReader } =
    await import("@zip.js/zip.js/index-native.js");

  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const files: Record<string, string> = Object.create(null);

  let entries = 0,
    bytes = 0;

  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (++entries > 5000) throw Error("Too many archive entries.");

      if (
        entry.directory ||
        entry.symlink ||
        entry.encrypted ||
        !/^extension\/.+\.jsonc?$/i.test(entry.filename)
      )
        continue;
      const key = entry.filename.slice(10);

      if (relative("", key) !== key || Object.hasOwn(files, key))
        throw Error("Invalid archive entry.");

      if (entry.uncompressedSize > 1_000_000) continue;
      const decoder = new TextDecoder();

      let source = "",
        size = 0;

      await entry.getData(
        new WritableStream<Uint8Array>({
          write(chunk) {
            bytes += chunk.length;
            size += chunk.length;

            if (bytes > 8_000_000 || size > 1_000_000)
              throw Error("Theme archive exceeds the expansion limit.");
            source += decoder.decode(chunk, { stream: true });
          },
        }),
        { checkCrc32: true, useWebWorkers: false },
      );
      files[key] = source + decoder.decode();
    }

    return unpack(files);
  } finally {
    await reader.close();
  }
}
