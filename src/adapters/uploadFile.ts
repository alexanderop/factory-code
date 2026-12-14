import { Predicate, Schema } from "effect";
import {
  Attachment,
  uploadLimit,
  imageLimit,
  previewBytes,
  uploadUrl,
} from "../../shared/uploads.ts";

export async function uploadFile(
  input: File,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  signal.throwIfAborted();

  return post(await prepare(input), signal, progress);
}

async function prepare(file: File) {
  if (file.size > uploadLimit) throw Error("Choose a file up to 2 GiB.");

  if (
    file.size <= imageLimit ||
    !/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)
  )
    return file;
  const bitmap = await createImageBitmap(file);

  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) throw Error("Could not resize the image.");

    for (let edge = 4096; edge >= 512; edge /= 2) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.88),
      );

      if (blob && blob.size <= imageLimit)
        return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {
          type: blob.type,
        });
    }

    throw Error("Image is too large to resize.");
  } finally {
    bitmap.close();
  }
}

function post(
  file: File,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  return new Promise<Attachment>((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/uploads");
    xhr.responseType = "json";
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-Factory-Code", "1");
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total)
        progress(Math.min(99, Math.floor((100 * e.loaded) / e.total)));
    };

    xhr.onload = () => {
      const value: unknown = xhr.response;

      if (xhr.status === 201 && Schema.is(Attachment)(value)) resolve(value);
      else
        reject(
          Error(
            Predicate.isString(value) ? value : "Upload failed. Try again.",
          ),
        );
    };

    xhr.onerror = () => reject(Error("Upload interrupted. Try again."));
    xhr.onabort = () => reject(Error("Cancelled"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

export async function readText(id: string, size: number, signal: AbortSignal) {
  const response = await fetch(uploadUrl(id), {
    signal,
    headers: size ? { Range: "bytes=0-" + (previewBytes - 1) } : {},
  });

  if (
    !response.ok ||
    Number(response.headers.get("content-length")) > previewBytes
  )
    throw Error();

  return response.text();
}
