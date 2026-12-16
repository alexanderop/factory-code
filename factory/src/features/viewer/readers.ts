import { documentKind, isArchive } from "../../../shared/documentKinds.ts";
import { Pdf } from "../pdf/view.ts";
import { Archive } from "../archive/view.ts";
import { DatabaseViewer } from "../database/view.ts";

export function readerFor(path: string, type?: string) {
  if (type === "application/pdf") return Pdf;

  if (type === "application/vnd.sqlite3") return DatabaseViewer;

  if (type && type !== "application/octet-stream") return null;
  const kind = documentKind(path);

  if (kind === "sqlite") return DatabaseViewer;

  if (!type && kind === "pdf") return Pdf;

  return isArchive(path) ? Archive : null;
}
