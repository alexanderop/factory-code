import { mediaKind } from "./media.ts";

export const documentLimit = 64 * 1024 * 1024;
export const entryLimit = 10 * 1024 * 1024;
export const archiveEntries = 2048;

export function documentKind(path: string) {
  if (/\.(sqlite3?|db)$/i.test(path)) return "sqlite";

  if (/\.pdf$/i.test(path)) return "pdf";

  if (/\.(zip|jar)$/i.test(path)) return "zip";

  if (/\.(tgz|gz)$/i.test(path)) return "gzip";

  if (/\.tar$/i.test(path)) return "tar";

  // Keep SVG editable as source in the file browser.
  if (mediaKind(path) && !/\.svg$/i.test(path)) return "media";

  return null;
}

export type DocumentKind = NonNullable<ReturnType<typeof documentKind>>;

export const isArchive = (path: string) => {
  const kind = documentKind(path);

  return kind === "zip" || kind === "gzip" || kind === "tar";
};

// Check the first TAR header before offering raw workspace bytes. The archive
// decoder verifies every member independently, including extended headers.
export function tarHeader(bytes: Uint8Array) {
  if (bytes.length < 512) return false;
  const block = bytes.subarray(0, 512);

  if (block.every((b) => b === 0)) return true;

  const field = String.fromCharCode(...block.subarray(148, 156))
    .replace(/\0/g, "")
    .trim();

  if (!/^[0-7]+$/.test(field)) return false;
  let sum = 0;

  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : block[i];

  return sum === Number.parseInt(field, 8);
}

export function headerMatches(kind: DocumentKind, bytes: Uint8Array) {
  if (kind === "media") return bytes.length > 0;

  if (kind === "sqlite")
    return (
      String.fromCharCode(...bytes.subarray(0, 16)) === "SQLite format 3\0"
    );

  if (kind === "pdf")
    return String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";

  if (kind === "tar") return tarHeader(bytes);

  if (kind === "gzip")
    return bytes[0] === 31 && bytes[1] === 139 && bytes[2] === 8;

  return (
    bytes[0] === 80 &&
    bytes[1] === 75 &&
    ((bytes[2] === 3 && bytes[3] === 4) ||
      (bytes[2] === 5 && bytes[3] === 6) ||
      (bytes[2] === 6 && bytes[3] === 6))
  );
}
