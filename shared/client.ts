import { Schema as S } from "effect";
import { Action, Reply, State } from "./contracts.ts";
import { ProjectRequest, ProjectReply } from "./projectActions.ts";
import { Connected, Report } from "./connected.ts";
import { PullRequest, PullReply } from "./pulls.ts";

// The loopback workspace API is intended for trusted clients on the host.
export function factoryClient(origin = "http://127.0.0.1:4547") {
  const url = new URL(origin);

  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.origin !== origin
  )
    throw Error("Choose a local Factory Code origin.");

  async function call(
    path: string,
    body?: Action | ProjectRequest | Connected | PullRequest,
  ) {
    const response = await fetch(url.origin + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: url.origin,
        "Content-Type": "application/json",
        "X-Factory-Code": "1",
      },
      redirect: "error",
      ...(body ? { body: JSON.stringify(body) } : undefined),
    });

    const data: unknown = await response.json();

    if (!response.ok) throw Error(S.decodeUnknownSync(S.String)(data));

    return data;
  }

  return {
    state: async () => S.decodeUnknownSync(State)(await call("v1/state")),
    act: async (action: Action) =>
      S.decodeUnknownSync(Reply)(await call("action", action)),
    scripts: async (action: ProjectRequest) =>
      S.decodeUnknownSync(ProjectReply)(await call("project-actions", action)),
    connected: async (action: Connected) =>
      S.decodeUnknownSync(Report)(await call("connected", action)),
    pulls: async (action: PullRequest) =>
      S.decodeUnknownSync(PullReply)(await call("pulls", action)),
  };
}
