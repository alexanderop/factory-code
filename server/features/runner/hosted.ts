import type { Store } from "../../ports.ts";
import { RunnerRequest } from "../../../shared/runner.ts";
import { fingerprint, validAlias } from "./protocol.ts";
import { Action, type RemoteInfo } from "../../../shared/contracts.ts";

export function hostedRuns(
  engine: {
    readonly store: Pick<Store, "state" | "get">;
    readonly act: (action: Action, hostedId?: string) => string;
  },
  paths: Record<string, string>,
  bedrock: boolean,
  head: (path: string) => string,
) {
  const projects = new Map<string, string>();

  for (const [alias, path] of Object.entries(paths)) {
    if (!validAlias(alias)) throw Error("Invalid checkout alias.");
    const id = engine.act(Action.cases.Add.make({ path }));
    projects.set(alias, id);
  }

  if (!projects.size) throw Error("Configure at least one checkout.");

  function describe(alias: string, id: string): RemoteInfo {
    engine.act(Action.cases.Refresh.make({ id }));
    const state = engine.store.state();
    const p = state.projects.find((p) => p.id === id)!;

    if (p.problem) throw Error(p.problem);
    const f = p.factory;

    const missing = f?.workers.find(
      (w) => !state.providers.includes(w.provider),
    );

    return {
      project: alias,
      branch: p.branch,
      head: head(p.path),
      revision: p.revision,
      factory: f?.name ?? "",
      fingerprint: fingerprint(f),
      warning:
        f?.warning || (missing ? "Missing CLI for " + missing.provider : ""),
      agents: state.providers,
      modelAccess: bedrock
        ? "Claude Code via Amazon Bedrock"
        : "Runner CLI settings",
      instructionSource: p.instructionSource ?? "",
    };
  }

  function handle(request: RunnerRequest) {
    const project = projects.get(request.project);

    if (!project) throw Error("Checkout not registered on this runner.");

    if (RunnerRequest.guards.Inspect(request))
      return describe(request.project, project);
    const { id } = request;

    if (!/^remote-[a-f0-9-]{36}$/.test(id)) throw Error("Invalid run ID.");

    if (RunnerRequest.guards.Start(request)) {
      if (engine.store.state().runs.some((r) => r.id === id))
        throw Error("Run already submitted.");
      const current = describe(request.project, project);

      if (
        request.head !== current.head ||
        request.revision !== current.revision
      )
        throw Error("Remote checkout changed. Review it again.");

      if (request.provider === "example") throw Error("Choose a live agent.");
      engine.act(
        Action.cases.Start.make({
          project,
          revision: current.revision,
          from: "",
          prompt: request.prompt,
          direct: request.direct,
          provider: request.provider,
          model: request.model,
        }),
        id,
      );
    } else {
      if (engine.store.get(id).project !== project)
        throw Error("Run belongs to another checkout.");

      if (RunnerRequest.guards.Stop(request))
        engine.act(Action.cases.Stop.make({ id }));

      if (RunnerRequest.guards.Answer(request))
        engine.act(
          Action.cases.Answer.make({
            id,
            version: request.version,
            approve: request.approve,
            note: request.note,
          }),
        );
    }

    const run = engine.store.get(id);

    // No remote worktree paths, local instruction snapshots or edit proposals.
    return {
      ...run,
      cwd: "",
      instructions: "",
      entries: run.entries.map((entry) => {
        const copy = { ...entry };
        delete copy.proposal;

        return copy;
      }),
    };
  }

  return handle;
}
