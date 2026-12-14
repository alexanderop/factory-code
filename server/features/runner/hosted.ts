import {
  canRestartSession,
  canTransferSession,
} from "../../../shared/sessions.ts";
import type { Skill, SkillProvider } from "../../../shared/skills.ts";
import { PermissionMode } from "../../../shared/permissions.ts";
import type { RunService } from "../runs/service.ts";
import type { Attachments } from "../../../shared/uploads.ts";
import { inputId, inputFiles } from "./inputs.ts";
import { branchPoint } from "../../../shared/forks.ts";
import { workspaceStamp } from "../../../shared/relocation.ts";
import { threadIds } from "../../../shared/context.ts";
import { issue, type Script } from "../../../shared/projectActions.ts";
import type { Slot } from "../../../shared/terminal.ts";
import { RunnerRequest } from "../../../shared/runner.ts";
import { fingerprint, validAlias, runnerStamp } from "./protocol.ts";
import {
  Action,
  type Run,
  type RemoteInfo,
} from "../../../shared/contracts.ts";

export function hostedRuns(
  engine: Pick<
    RunService,
    | "store"
    | "act"
    | "handle"
    | "steering"
    | "streams"
    | "permissions"
    | "sessions"
  >,
  paths: Record<string, string>,
  bedrock: boolean,
  head: (path: string) => string,
  verify: (items: Attachments, scope: string) => readonly string[],
  allowFullAccess = false,
  skills?: (
    project: string,
    id: string,
    provider: SkillProvider,
  ) => Promise<readonly Skill[]>,
  terminal = false,
  models?: (
    refresh: boolean,
    acp?: import("../../../shared/models.ts").AcpLookup,
  ) => Promise<import("../../../shared/models.ts").Discovery>,
  workspace = false,
  shells?: {
    hasShell: (id: string) => boolean;
    runScript: (run: Run, script: Script, trigger: "manual") => { slot: Slot };
  },
) {
  const permissionModes = PermissionMode.literals.filter(
    (mode) =>
      (mode !== "full" || allowFullAccess) &&
      (engine.store.state().managedModes?.includes(mode) ?? true),
  );

  function checkMode(mode: PermissionMode) {
    if (!permissionModes.includes(mode))
      throw Error("This permission mode is disabled on the runner.");
  }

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
      interactive: true,
      ...(workspace ? { workspace: true } : undefined),
      ...(terminal ? { terminal: true } : undefined),
      goals: true,
      nativeSessions: true,
      permissionModes,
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

  function scope(alias: string, id: string) {
    const project = projects.get(alias);

    if (!project || !/^remote-[a-f0-9-]{36}$/.test(id))
      throw Error("Invalid runner destination.");
    const run = engine.store.state().runs.find((r) => r.id === id);

    if (run && (run.project !== project || !run.paired))
      throw Error("This run cannot receive files.");

    return JSON.stringify([project, id]);
  }

  async function handle(request: RunnerRequest) {
    const project = projects.get(request.project);

    if (!project) throw Error("Checkout not registered on this runner.");

    if (RunnerRequest.guards.Inspect(request))
      return describe(request.project, project);

    if (RunnerRequest.guards.Models(request)) {
      if (!models)
        throw Error("Model discovery is unavailable on this runner.");

      return models(request.refresh, request.acp);
    }

    const { id } = request;

    if (RunnerRequest.isAnyOf(["Preview", "Document"])(request))
      throw Error("Use the preview endpoint.");

    if (RunnerRequest.guards.Skills(request)) {
      if (!skills) throw Error("Skills unavailable on this runner.");

      if (id) {
        scope(request.project, id);

        if (!engine.store.get(id).paired) throw Error("Not a paired thread.");
      }

      return skills(project, id, request.provider);
    }

    if (!/^remote-[a-f0-9-]{36}$/.test(id)) throw Error("Invalid run ID.");

    if (RunnerRequest.isAnyOf(["Workspace", "Script"])(request)) {
      scope(request.project, id);
      const run = engine.store.get(id);

      if (
        !workspace ||
        !run.paired ||
        run.archived ||
        request.version !== run.updated
      )
        throw Error("Enable workspace access and refresh this thread first.");

      if (RunnerRequest.guards.Script(request)) {
        if (
          !shells ||
          !terminal ||
          issue([request.script]) ||
          run.missing ||
          run.sideChat
        )
          throw Error("Check runner terminal access and the action.");

        return shells.runScript(run, request.script, "manual").slot;
      }

      const { action } = request;

      if (action.id !== id) throw Error("Unexpected workspace target.");

      if (Action.isAnyOf(["SideChat", "Delegate"])(action)) {
        checkMode(run.permission ?? "standard");

        if (
          action.threadAccess?.length ||
          threadIds(action.prompt).length ||
          action.attachments?.length
        )
          throw Error("Start the remote chat with text, then attach files.");
      }

      const translated = Action.guards.CheckFolder(action)
        ? { ...action, expected: workspaceStamp(run) }
        : "expected" in action
          ? {
              ...action,
              expected: branchPoint(
                run,
                "reply" in action ? action.reply : null,
              ),
            }
          : "version" in action
            ? { ...action, version: run.updated }
            : action;

      return engine.handle(translated, shells?.hasShell);
    }

    if (RunnerRequest.guards.ExportSession(request)) {
      scope(request.project, id);
      const run = engine.store.get(id);

      if (run.updated !== request.version || !run.paired)
        throw Error("Refresh the remote session first.");

      return engine.sessions.exportSession(run);
    }

    if (RunnerRequest.guards.Upload(request))
      throw Error("Upload files through the transfer endpoint.");

    if (RunnerRequest.guards.ImportSession(request)) {
      scope(request.project, id);
      engine.sessions.install(project, id, request.archive, true);
    } else if (RunnerRequest.isAnyOf(["Start", "StartControlled"])(request)) {
      const controlled = RunnerRequest.guards.StartControlled(request);
      const permission = controlled ? request.permission : "standard";
      checkMode(permission);

      if (!controlled && request.options?.permissions)
        throw Error("Review permissions before starting.");

      const options = controlled
        ? { ...request.options, permissions: true }
        : request.options;

      if (engine.store.state().runs.some((r) => r.id === id))
        throw Error("Run already submitted.");
      const current = describe(request.project, project);

      if (
        request.head !== current.head ||
        request.revision !== current.revision
      )
        throw Error("Remote checkout changed. Review it again.");

      if (request.provider === "example") throw Error("Choose a live agent.");

      if (request.attachments?.length)
        verify(request.attachments, scope(request.project, id));
      engine.act(
        Action.cases.Start.make({
          permission,
          attachments: request.attachments ?? [],
          project,
          revision: current.revision,
          from: "",
          prompt: request.prompt,
          direct: request.direct,
          provider: request.provider,
          model: request.model,
        }),
        {
          id,
          options: options
            ? { ...options, workspace, actions: workspace && terminal }
            : undefined,
        },
      );
    } else {
      if (engine.store.get(id).project !== project)
        throw Error("Run belongs to another checkout.");

      const current = engine.store.get(id);

      if (RunnerRequest.guards.Answer(request) && current.paired?.permissions)
        throw Error("Update the client to continue this thread.");

      if (RunnerRequest.isAnyOf(["Input", "Controlled"])(request)) {
        const controlled = RunnerRequest.guards.Controlled(request);

        if (controlled !== !!current.paired?.permissions)
          throw Error("Runner permissions changed. Review this thread again.");
        const action = request.action;

        const target = Action.guards.Answer(action)
          ? action.id
          : inputId(action);

        if (!current.paired || target !== id || current.archived)
          throw Error("Invalid runner input.");

        if (Action.guards.SetPermission(action)) {
          if (!controlled || current.updated !== request.version)
            throw Error("Review the current permissions.");
          checkMode(action.mode);
        } else if (!Action.guards.Answer(action) || action.approve)
          checkMode(current.permission ?? "standard");

        if (!Action.guards.Answer(action))
          verify(inputFiles(action), scope(request.project, id));

        if (Action.guards.Start(action)) {
          if (
            current.updated !== request.version ||
            action.design ||
            action.sideParent
          )
            throw Error("This remote thread changed. Review it again.");
          await engine.handle({ ...action, project, from: id });
        } else if (Action.guards.Answer(action)) {
          engine.act({ ...action, version: request.version });
        } else if (Action.guards.ReplyQuestion(action)) {
          await engine.handle({ ...action, version: request.version });
        } else await engine.handle(action);
      }

      if (RunnerRequest.guards.Stop(request))
        engine.act(
          Action.cases.Stop.make(
            request.turn === undefined ? { id } : { id, turn: request.turn },
          ),
        );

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

    const pending = run.paired?.permissions
      ? {
          permissionModes,
          approvals: engine.permissions
            .snapshot()
            .filter((job) => job.id === id),
        }
      : {};

    const live = {
      ...pending,
      preview: run.paired ? (engine.streams.current(id) ?? null) : null,
      control: run.paired ? (engine.steering.snapshot()?.[id] ?? null) : null,
    };

    if (
      run.paired &&
      RunnerRequest.guards.Status(request) &&
      request.stamp === runnerStamp(run)
    )
      return { id, stamp: request.stamp, ...live };

    // No remote worktree paths, local instruction snapshots or edit proposals.
    const exposed = run.paired
      ? {
          ...run,
          paired: {
            ...run.paired,
            workspace,
            actions: workspace && terminal,
            sessions: true,
            goals: true,
            restartable: canRestartSession(run),
            transferable: canTransferSession(run),
          },
        }
      : run;

    return {
      ...exposed,
      execution: null,
      nativeSession: null,
      ...live,
      checkpoints: [],
      cwd: "",
      instructions: "",
      entries: run.entries.map((entry) => {
        const copy = { ...entry };
        delete copy.proposal;

        // Keep stable positions and status for the activity log. Command
        // text, local file names, inputs and output stay on the runner.
        if (copy.tool)
          copy.tool = {
            ...copy.tool,
            files: [],
            input: "",
            output: "",
            clipped: false,
          };

        return copy;
      }),
    };
  }

  return { handle, scope, registered: new Set(projects.values()) };
}
