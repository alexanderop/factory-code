import { Schema as S } from "effect";
import { SessionArchive } from "../../../shared/sessionTransfer.ts";
import { RunnerRequest, RunnerSnapshot } from "../../../shared/runner.ts";
import type { Action, Run } from "../../../shared/contracts.ts";
import type { Store, ProjectFiles } from "../../ports.ts";
import type { remoteRunner } from "../runner/service.ts";
import { chatFactory } from "../../domain/chatFactory.ts";
import { entry } from "./events.ts";

export function sessionTransfers(
  store: Store,
  files: ProjectFiles,
  remote: ReturnType<typeof remoteRunner>,
) {
  function install(
    project: string,
    id: string,
    archive: SessionArchive,
    paired = false,
  ) {
    const state = store.state();
    const p = state.projects.find((p) => p.id === project);

    if (
      !p ||
      p.folder ||
      (p.problem && p.problem !== p.factoryProblem) ||
      !state.providers.includes(archive.provider) ||
      state.runs.some((r) => r.id === id)
    )
      throw Error(
        "Choose a Git project with the matching CLI and a new thread.",
      );

    const destination = files.effective(
      files.inspect(p.id, p.path, p.example),
      store.currentDefaults(),
    );

    const current = destination.project;

    if (
      (current.problem && current.problem !== current.factoryProblem) ||
      current.branch !== p.branch
    )
      throw Error(
        "Refresh the destination project and check its instructions.",
      );
    const installSession = files.prepareSession(archive);
    const now = Date.now();

    const run: Run = {
      id,
      project,
      ...files.checkout(current, id),
      instructions: destination.instructions,
      instructionSource: current.instructionSource ?? "",
      title: archive.title + " · handoff",
      provider: archive.provider,
      model: archive.model,
      status: "ready",
      stage: "",
      created: now,
      updated: now,
      archived: false,
      permission: "standard",
      diff: "",
      factory: chatFactory(archive.provider),
      ...(paired
        ? {
            paired: {
              permissions: true,
              nativeSessions: true,
              streamCodex: true,
              steerClaude: true,
              sessions: true,
              goals: true,
            },
          }
        : undefined),
      entries: [
        ...archive.messages.map((m) => ({
          ...entry("chat", m.kind, m.text),
          time: m.time,
        })),
        entry(
          "",
          "log",
          "Native session transferred. Files remain on the source host.",
        ),
      ],
    };

    store.save(installSession(run));

    return id;
  }

  async function transfer(
    action: Extract<Action, { _tag: "TransferSession" }>,
  ) {
    const source = store.get(action.id);

    if (
      source.updated !== action.version ||
      source.status === "running" ||
      source.status === "waiting" ||
      source.archived ||
      source.cloud ||
      source.remote?.environment === action.environment ||
      (!source.remote && action.environment === "local")
    )
      throw Error(
        "Refresh and select an idle native conversation and another host.",
      );
    let archive: SessionArchive;

    if (source.remote) {
      const { env, alias } = remote.target({
        environment: source.remote.environment,
        project: source.project,
      });

      if (alias !== source.remote.project)
        throw Error("Runner mapping changed.");
      archive = S.decodeUnknownSync(SessionArchive)(
        await remote.call(
          env,
          RunnerRequest.cases.ExportSession.make({
            project: alias,
            id: source.id,
            version: source.remote.version,
          }),
        ),
      );
    } else archive = files.exportSession(source);

    if (
      source.provider !== archive.provider ||
      store.get(source.id).updated !== action.version
    )
      throw Error("Review the current source session.");

    if (action.environment === "local") {
      if (!store.state().models.nativeSessions)
        throw Error("Enable native sessions in Providers first.");

      return install(source.project, crypto.randomUUID(), archive);
    }

    const { env, alias } = remote.target({
      environment: action.environment,
      project: source.project,
    });

    const id = "remote-" + crypto.randomUUID();

    const result = S.decodeUnknownSync(RunnerSnapshot)(
      await remote.call(
        env,
        RunnerRequest.cases.ImportSession.make({ project: alias, id, archive }),
      ),
    );

    if (
      result.id !== id ||
      result.status !== "ready" ||
      result.provider !== archive.provider ||
      !result.paired?.nativeSessions ||
      result.permission !== "standard" ||
      result.remote ||
      result.cloud ||
      !result.permissionModes
    )
      throw Error("Runner did not confirm the transferred session.");
    const { permissionModes, ...copy } = result;
    store.save({
      ...copy,
      cwd: "",
      instructions: "",
      nativeSession: null,
      project: source.project,
      remote: {
        project: alias,
        environment: env.id,
        name: env.name,
        version: result.updated,
        notice: "",
        interactive: true,
        permissionModes,
      },
    });

    return id;
  }

  return { exportSession: files.exportSession, install, transfer };
}
