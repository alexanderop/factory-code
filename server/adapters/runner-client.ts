import { openAsBlob } from "node:fs";
import type { Uploads } from "./uploads.ts";
import { Predicate, type Schema as S } from "effect";
import type { Connection, RunnerClient } from "../ports.ts";
import { RunnerRequest } from "../../shared/runner.ts";

export function runnerConnection(
  tokens: ReadonlyMap<string, string>,
  env: Connection,
) {
  const token = tokens.get(env.tokenKey);

  if (!/^FACTORY_CODE_TOKEN_[A-Z0-9_]+$/.test(env.tokenKey))
    throw Error(
      "Enter a variable name like FACTORY_CODE_TOKEN_TEAM. Keep the token itself out of this form.",
    );

  if (!token)
    throw Error("Set " + env.tokenKey + " before starting Factory Code.");
  const url = new URL(env.url);

  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && url.hostname === "127.0.0.1")
    )
  )
    throw Error("Use an HTTPS origin or an HTTP tunnel at 127.0.0.1.");

  return { token, url };
}

export function runnerClient(
  tokens: ReadonlyMap<string, string>,
  storage?: Uploads,
): RunnerClient {
  return async (
    env: Connection,
    body: RunnerRequest,
    signal?: AbortSignal,
    progress?: (bytes: number) => void,
  ): Promise<S.Json> => {
    const { token, url } = runnerConnection(tokens, env);
    const upload = RunnerRequest.guards.Upload(body);
    const timeout = AbortSignal.timeout(upload ? 30 * 60 * 1000 : 30000);
    const headers = new Headers({ Authorization: "Bearer " + token });
    let payload: BodyInit;

    if (upload) {
      if (!storage) throw Error("Upload storage unavailable.");
      const [path] = storage.verify([body.file]);
      const blob = await openAsBlob(path);

      if (blob.size !== body.file.size) throw Error("File size changed.");

      if (progress && blob.size) {
        let bytes = 0;
        headers.set("Content-Length", String(blob.size));
        payload = blob.stream().pipeThrough(
          new TransformStream({
            transform(chunk, controller) {
              controller.enqueue(chunk);
              bytes += chunk.byteLength;
              progress(bytes);
            },
          }),
        );
      } else payload = blob;
      headers.set("Content-Type", "application/octet-stream");
      headers.set(
        "X-Factory-Transfer",
        Buffer.from(
          JSON.stringify({
            id: body.id,
            project: body.project,
            name: body.file.name,
          }),
        ).toString("base64url"),
      );
    } else {
      headers.set("Content-Type", "application/json");
      payload = JSON.stringify(body);
    }

    const response = await fetch(
      new URL(upload ? "/v1/upload" : "/v1/run", url),
      {
        method: "POST",
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers,
        body: payload,
        ...(upload ? { duplex: "half" } : undefined),
      },
    );

    const data: S.Json = await response.json();

    if (!response.ok)
      throw Error(
        Predicate.isString(data)
          ? data.slice(0, 400)
          : "The runner refused the request.",
      );

    return data;
  };
}
