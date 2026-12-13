import { Predicate, type Schema as S } from "effect";
import type { Connection, RunnerClient } from "../ports.ts";
import type { RunnerRequest } from "../../shared/runner.ts";

export function runnerClient(
  tokens: ReadonlyMap<string, string>,
): RunnerClient {
  return async (
    env: Connection,
    body: RunnerRequest,
    signal?: AbortSignal,
  ): Promise<S.Json> => {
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
    const timeout = AbortSignal.timeout(15000);

    const response = await fetch(new URL("/v1/run", url), {
      method: "POST",
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });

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
