import { Schema as S } from "effect";

export const Attachment = S.Struct({
  id: S.String,
  name: S.String,
  type: S.String,
  size: S.Int,
});

export type Attachment = typeof Attachment.Type;

export const Attachments = S.Array(Attachment);
export const optionalAttachments = S.optionalKey(Attachments);

export type Attachments = typeof Attachments.Type;

export const maxFiles = 100;
export const imageLimit = 10 * 1024 * 1024;
export const uploadLimit = 2 * 1024 * 1024 * 1024;

export function attachmentProblem(files: Attachments) {
  if (files.length > maxFiles) return "Attach up to 100 files per message.";
  let images = 0;
  const ids = new Set<string>();

  for (const file of files) {
    if (ids.has(file.id)) return "This file is already attached.";
    ids.add(file.id);

    if (file.size < 0 || file.size > uploadLimit)
      return "Attach files up to 2 GiB each.";

    if (file.type.startsWith("image/")) {
      if (file.size > imageLimit) return "Each image must fit within 10 MiB.";
      images += file.size;
    }
  }

  return images > imageLimit * 8
    ? "Attach up to 80 MiB of images per message."
    : "";
}

export function sizeLabel(bytes: number) {
  if (bytes < 1024) return bytes + " B";

  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + " KiB";

  return (bytes / (1024 * 1024)).toFixed(1) + " MiB";
}

export const uploadUrl = (id: string) =>
  "/api/uploads/" + encodeURIComponent(id);

export function attachmentFields(attachments: Attachments) {
  return attachments.length ? { attachments } : {};
}

export const previewBytes = 256 * 1024;

// Ephemeral desktop-to-runner progress. Never stored in thread history.
export const RunnerTransfers = S.Array(
  S.Struct({
    token: S.String,
    destination: S.String,
    name: S.String,
    index: S.Int,
    count: S.Int,
    bytes: S.Int,
    size: S.Int,
  }),
);

export type RunnerTransfers = typeof RunnerTransfers.Type;
