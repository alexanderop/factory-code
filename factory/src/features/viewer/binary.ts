import { Predicate, Schema as S } from "effect";
import { documentLimit, WorkspaceDocument } from "../../../shared/documents.ts";
import { uploadUrl } from "../../../shared/uploads.ts";

export const Source = S.Union([
  WorkspaceDocument,
  S.Struct({ local: S.instanceOf(Blob) }),
  S.Struct({ upload: S.String, size: S.Int }),
]);

export type Source = typeof Source.Type;

export const Props = S.Struct({ name: S.String, source: Source });

export type Props = typeof Props.Type;

export function download(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = name.split("/").at(-1) ?? "document";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function fetchDocument(
  source: Source,
  signal: AbortSignal,
  kind: "PDF" | "Archive" | "SQLite" | "Media",
) {
  const large = kind + " previews support up to 64 MiB.";

  if ("local" in source) {
    if (source.local.size > documentLimit) throw Error(large);

    return source.local;
  }

  if ("upload" in source && source.size > documentLimit) throw Error(large);

  const response =
    "upload" in source
      ? await fetch(uploadUrl(source.upload), { signal })
      : await fetch("/api/document", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Factory-Code": "1",
          },
          body: JSON.stringify(source),
          signal,
        });

  if (!response.ok) {
    if (response.status === 400) {
      const problem: unknown = await response.json();

      if (!Predicate.isString(problem) || !problem)
        throw Error(kind + " unavailable.");
      throw Error(String(problem).slice(0, 300));
    }

    throw Error(kind + " unavailable. Check that the file still exists.");
  }

  const mime = response.headers.get("content-type");

  const matches =
    kind === "PDF"
      ? mime === "application/pdf"
      : mime === "application/octet-stream" ||
        (kind === "SQLite" && mime === "application/vnd.sqlite3");

  if (!matches) throw Error("Unexpected document type.");
  const length = Number(response.headers.get("content-length"));

  if (!Number.isSafeInteger(length) || length <= 0 || length > documentLimit)
    throw Error(large);
  const data = await response.blob();

  if (data.size !== length) throw Error("Incomplete download. Try again.");

  return data;
}
