import { branchPoint } from "../../../shared/forks.ts";
import { workspaceStamp } from "../../../shared/relocation.ts";
import { Slot } from "../../../shared/terminal.ts";
import {
  type ProjectRequest,
  ProjectReply,
} from "../../../shared/projectActions.ts";
import {
  WorkspaceResult,
  type WorkspaceCommand,
} from "../../../shared/runner.ts";
import { Discovery, type AcpLookup } from "../../../shared/models.ts";
import { Skills, type SkillTarget } from "../../../shared/skills.ts";
import { goalCommand } from "../../../shared/goals.ts";
import { checkObjective } from "../runs/goals.ts";
import { canRestartSession, sessionCommand } from "../../../shared/sessions.ts";
import { runnerTransfers } from "./transfers.ts";
import { permissionService } from "../runs/permissions.ts";
import type {
  Approval as ToolApproval,
  PermissionMode,
} from "../../../shared/permissions.ts";
import { replyStreams } from "../runs/streaming.ts";
import { steeringService } from "../runs/steering.ts";
import { joinGroup } from "../../domain/groups.ts";
import { awake } from "../../../shared/triage.ts";
import { Effect, Schedule, Schema as S, type Scope } from "effect";
import {
  RemoteInfo,
  ungrouped,
  Run,
  permitted,
  Action,
  type RemotePlan,
} from "../../../shared/contracts.ts";
import type { ProjectFiles } from "../../ports.ts";
import {
  inputId,
  inputFiles,
  transfer,
  translated,
  restoreFiles,
} from "./inputs.ts";
import { requestText } from "../runs/queue.ts";
import { attachmentFields } from "../../../shared/uploads.ts";
import { validQuestions } from "../../../shared/questions.ts";
import {
  RunnerRequest,
  RunnerSnapshot,
  Resource,
  RunnerPulse,
  type RunnerInput,
} from "../../../shared/runner.ts";
import { fingerprint, validAlias, runnerStamp } from "./protocol.ts";
import type { Store, Inspect, RunnerClient, Connection } from "../../ports.ts";
import { explain } from "../../domain/errors.ts";
import { chatFactory } from "../../domain/chatFactory.ts";

function modeFields(permissionModes?: readonly PermissionMode[]) {
  return permissionModes ? { permissionModes } : {};
}

type Check = Extract<Action, { _tag: "CheckRunner" }>;

type Approval = { check: Check; plan: RemotePlan; expires: number };

export function remoteRunner(
  store: Pick<Store, "state" | "get" | "save" | "rewind" | "setEnvironments">,
  scope: Scope.Scope,
  call: RunnerClient,
  inspect: Inspect,
  verify: ProjectFiles["verifyUploads"],
) {
  const channels = {
    streams: replyStreams(),
    permissions: permissionService(store),
    steering: steeringService(store),
  };

  const transfers = runnerTransfers();
  const approvals = new Map<string, Approval>();
  const watching = new Set<string>();
  const sending = new Set<string>();
  const generations = new Map<string, number>();

  const find = (id: string, read = false) => {
    const policy = store.state().daily?.access?.[id];

    if (policy === "Blocked" || (!read && policy === "Read only"))
      throw Error("Environment access is restricted in Connected workspaces.");
    const env = store.state().environments.find((item) => item.id === id);

    if (!env) throw Error("Choose a connected environment.");

    return env;
  };

  function project(id: string) {
    const p = store.state().projects.find((p) => p.id === id);

    if (!p) throw Error("Select a project.");

    return inspect(p.id, p.path);
  }

  async function describe(env: Connection, alias: string) {
    if (!validAlias(alias))
      throw Error("Enter the project key registered on the runner.");

    const info = S.decodeUnknownSync(RemoteInfo)(
      await call(env, RunnerRequest.cases.Inspect.make({ project: alias })),
    );

    if (info.project !== alias)
      throw Error("Unexpected project on the runner.");

    return info;
  }

  async function capabilities(env: Connection, alias: string, id: string) {
    const info = await describe(env, alias),
      p = project(id);

    return {
      interactive: !!info.interactive,
      ...(info.workspace ? { workspace: true } : undefined),
      ...(info.terminal ? { terminal: true } : undefined),
      ...modeFields(info.permissionModes),
      agents: info.agents,
      modelAccess: info.modelAccess,
      factoryReady:
        !!p.factory &&
        !info.warning &&
        info.fingerprint === fingerprint(p.factory),
    };
  }

  function active(environment: string, project?: string) {
    return store
      .state()
      .runs.some(
        (r) =>
          r.remote?.environment === environment &&
          (!project || r.project === project) &&
          ["running", "waiting"].includes(r.status),
      );
  }

  function target(check: Pick<Check, "environment" | "project">, read = false) {
    const env = find(check.environment, read),
      p = project(check.project);

    const alias = env.projects[p.id];

    if (!alias || p.problem || !permitted(p.factory, env.name))
      throw Error("This environment is unavailable for the project.");

    return { env, p, alias };
  }

  function validatePermissions(
    run: Run,
    expected: boolean,
    modes?: readonly PermissionMode[],
    jobs?: readonly ToolApproval[],
  ) {
    if (
      expected !== !!run.paired?.permissions ||
      expected !== !!modes ||
      expected !== !!jobs ||
      (expected && (!run.permission || !modes?.includes("standard"))) ||
      (!expected && run.permission && run.permission !== "standard")
    )
      throw Error("Runner permission support changed. Update the runner.");

    if (!jobs?.length) return;

    if (
      run.status !== "running" ||
      run.permission === "standard" ||
      jobs.length > 12 ||
      new Set(jobs.map((job) => job.key)).size !== jobs.length ||
      jobs.some(
        (job) =>
          job.id !== run.id ||
          !/^[a-f0-9-]{36}$/.test(job.key) ||
          job.title.length +
            job.details.length +
            job.reason.length +
            job.scope.length >
            128 * 1024,
      )
    )
      throw Error("Unexpected runner approval request.");
  }

  function apply(id: string, data: S.Json, rewind = false) {
    const {
      control,
      preview,
      approvals: jobs,
      permissionModes,
      ...snapshot
    } = S.decodeUnknownSync(RunnerSnapshot)(data);

    const prev = store.get(id),
      remote = prev.remote!;

    if (remote.version > snapshot.updated) return;
    const fresh = restoreFiles(snapshot, remote.files);
    // A prior call may have committed on the runner before its response was lost.
    rewind ||=
      !!remote.pendingRewind &&
      fresh.rewindReceipt === remote.pendingRewind &&
      fresh.updated > remote.version;
    validatePermissions(fresh, !!remote.permissionModes, permissionModes, jobs);

    if (
      !remote.version &&
      (fresh.permission ?? "standard") !== (prev.permission ?? "standard")
    )
      throw Error("The runner did not confirm the requested permissions.");

    if (
      fresh.entries.some((e) => e.proposal) ||
      fresh.id !== id ||
      fresh.remote ||
      fresh.cloud ||
      fresh.design ||
      !!fresh.paired !== !!remote.interactive ||
      (!remote.interactive && fresh.provider !== prev.provider) ||
      fresh.provider === "example" ||
      fresh.questions?.some(
        (set) => !remote.interactive || !validQuestions(set.items),
      ) ||
      (!rewind &&
        (fresh.entries.length < prev.entries.length ||
          (prev.entries.length > 0 &&
            fresh.entries[0]?.text !== prev.entries[0]?.text)))
    )
      throw Error("Unexpected remote run.");

    function relay() {
      if (!remote.interactive) return;
      channels.permissions.relay(id, jobs ?? []);
      channels.steering.relay(id, fresh.status === "running" ? control : null);
      channels.streams.relay(fresh, preview);
    }

    if (
      remote.version === fresh.updated &&
      !remote.notice &&
      prev.paired?.workspace === fresh.paired?.workspace &&
      prev.paired?.actions === fresh.paired?.actions &&
      prev.paired?.sessions === fresh.paired?.sessions &&
      prev.paired?.goals === fresh.paired?.goals &&
      JSON.stringify(remote.permissionModes) ===
        JSON.stringify(permissionModes) &&
      JSON.stringify([prev.questions, prev.queue]) ===
        JSON.stringify([fresh.questions, fresh.queue])
    )
      return relay();

    const run: Run = {
      ...fresh,
      id,
      project: prev.project,
      usage: (fresh.usage ?? []).map((reading) => ({
        ...reading,
        project: prev.project,
      })),
      created: prev.created,
      title: prev.title,
      organization: prev.organization ?? ungrouped,
      triage: prev.triage ?? awake,
      grouping: prev.grouping ?? null,
      sidebarVersion: prev.sidebarVersion ?? "",
      archived: prev.archived,
      updated: Math.max(prev.updated + 1, Date.now()),
      cwd: "",
      instructions: "",
      remote: {
        ...remote,
        ...modeFields(permissionModes),
        version: fresh.updated,
        pendingRewind: "",
        notice: "",
      },
    };

    if (rewind) store.rewind(prev, run);
    else store.save(run);
    relay();
  }

  function notice(id: string, message: string) {
    const run = store.get(id);

    channels.permissions.relay(id, []);
    channels.steering.relay(id, null);

    if (!run.remote || run.remote.notice === message) return;
    store.save({ ...run, remote: { ...run.remote, notice: message } });
  }

  async function sync(
    id: string,
    action?: Extract<Action, { _tag: "Stop" | "Answer" }>,
    signal?: AbortSignal,
  ) {
    const run = store.get(id),
      remote = run.remote;

    if (!remote) throw Error("Select a remote run.");

    if (Action.guards.Answer(action) && action.version !== run.updated)
      throw Error("This approval changed. Refresh the run.");
    const project = remote.project;

    const request: RunnerRequest = Action.guards.Answer(action)
      ? remote.permissionModes
        ? RunnerRequest.cases.Controlled.make({
            id,
            project,
            version: remote.version,
            action,
          })
        : { ...action, project, version: remote.version }
      : action
        ? { ...action, project }
        : RunnerRequest.cases.Status.make(
            remote.interactive && signal && !remote.notice
              ? { id, project, stamp: runnerStamp(run) }
              : { id, project },
          );

    const generation = generations.get(id);

    const result = await call(
      find(remote.environment, !action),
      request,
      signal,
    );

    if (!action && generation !== generations.get(id)) return;

    if (action) generations.set(id, (generations.get(id) ?? 0) + 1);

    if (signal?.aborted) return;

    if (S.is(RunnerPulse)(result)) {
      const latest = store.get(id);

      if (
        !RunnerRequest.guards.Status(request) ||
        result.id !== id ||
        result.stamp !== request.stamp
      )
        throw Error("Unexpected runner status.");

      if (runnerStamp(latest) === result.stamp && latest.status === "running") {
        validatePermissions(
          latest,
          !!latest.remote?.permissionModes,
          result.permissionModes,
          result.approvals,
        );
        channels.permissions.relay(id, result.approvals ?? []);
        channels.steering.relay(id, result.control);
        channels.streams.relay(latest, result.preview);
      }

      return;
    }

    apply(id, result);
  }

  function watch(id: string) {
    if (watching.has(id)) return;
    watching.add(id);

    const poll = Effect.fn("Runner.poll")(function* () {
      if (store.get(id).status !== "running") return false;
      yield* Effect.tryPromise((signal) => sync(id, undefined, signal)).pipe(
        Effect.catch(() =>
          Effect.sync(() =>
            notice(id, "Connection interrupted. Retrying status…"),
          ),
        ),
      );

      return store.get(id).status === "running";
    });

    Effect.runSync(
      Effect.forkIn(
        poll().pipe(
          Effect.repeat({
            schedule: Schedule.spaced(
              store.get(id).remote?.interactive ? "1 second" : "3 seconds",
            ),
            while: (again) => again,
          }),
          Effect.ensuring(Effect.sync(() => watching.delete(id))),
        ),
        scope,
      ),
    );
  }

  async function input(action: RunnerInput) {
    const id = inputId(action);
    const run = store.get(id);
    const remote = run.remote;

    if (!remote?.interactive || run.archived || remote.version === 0)
      throw Error("Refresh this thread or update the runner before sending.");

    if (Action.guards.RestartSession(action) && !canRestartSession(run))
      throw Error("Refresh the runner session before restarting.");
    const candidate = Action.guards.Queue(action) ? action.change : action;

    if (
      "prompt" in candidate &&
      goalCommand(candidate.prompt) &&
      !run.paired?.goals
    )
      throw Error("Update the runner to use goals.");

    if (
      "prompt" in candidate &&
      sessionCommand(candidate.prompt) &&
      !("attachments" in candidate && candidate.attachments?.length) &&
      !run.paired?.sessions
    )
      throw Error(
        "Update the runner and refresh the thread to use session commands.",
      );
    const env = find(remote.environment);
    const p = project(run.project);

    if (
      env.projects[p.id] !== remote.project ||
      !permitted(p.factory, env.name)
    )
      throw Error("This checkout is no longer linked to the thread.");

    if (
      Action.guards.Start(action) &&
      (action.project !== p.id ||
        action.remoteVersion !== remote.version ||
        run.status === "running" ||
        run.status === "waiting")
    )
      throw Error("The remote thread changed. Review it again.");

    if (Action.guards.ReplyQuestion(action)) {
      if (
        !run.questions?.some((q) => q.key === action.key) ||
        (action.mode === "start" && action.version !== run.updated)
      )
        throw Error("The remote question changed. Refresh the thread.");
    }

    if (Action.guards.DecidePermission(action)) {
      const job = channels.permissions.outstanding(id, action.key);

      if (
        !remote.permissionModes ||
        remote.notice ||
        run.status !== "running" ||
        !job ||
        (!job.session && action.choice === "session")
      )
        throw Error("This runner approval is no longer available.");
    }

    if (
      Action.guards.SetPermission(action) &&
      (remote.notice ||
        !remote.permissionModes?.includes(action.mode) ||
        run.permission !== action.expected)
    )
      throw Error(
        "Review the current runner permissions before changing modes.",
      );

    if (sending.has(id))
      throw Error("Wait for the runner to receive the previous message.");
    sending.add(id);
    let submitted = false;

    try {
      const items = inputFiles(action);
      verify(items);

      const { files, receipts } = await transfer(
        call,
        transfers,
        env,
        id,
        remote.project,
        items,
        run,
      );

      const current = store.get(id);

      if (files.length && current.remote)
        store.save({
          ...current,
          remote: { ...current.remote, files: receipts },
        });

      if (
        store.get(id).archived ||
        find(env.id).projects[p.id] !== remote.project
      )
        throw Error("The remote destination changed.");

      const makeInput = remote.permissionModes
        ? RunnerRequest.cases.Controlled.make
        : RunnerRequest.cases.Input.make;

      const request = makeInput({
        id,
        project: remote.project,
        version: remote.version,
        action: translated(action, files),
      });

      submitted = true;
      const result = await call(env, request);
      generations.set(id, (generations.get(id) ?? 0) + 1);
      apply(id, result);
      watch(id);

      return { id };
    } catch (error) {
      if (!submitted) throw error;
      generations.set(id, (generations.get(id) ?? 0) + 1);
      channels.permissions.relay(id, []);
      // Never replay an ambiguous submission. Reconcile from the host.
      await sync(id).catch(() =>
        notice(id, "Delivery unconfirmed. Refresh before retrying."),
      );
      watch(id);
      throw error;
    } finally {
      sending.delete(id);
    }
  }

  async function handle(
    action: Action,
  ): Promise<{ id: string; remotePlan?: RemotePlan }> {
    const state = store.state();

    return Action.matchOrElse(
      action,
      {
        ConnectRunner: async (action) => {
          const name = action.name.trim(),
            alias = action.alias.trim();

          if (
            !name ||
            name.length > 50 ||
            /^(local|github|github actions)$/i.test(name)
          )
            throw Error("Choose a distinct name up to 50 characters.");
          project(action.project);

          const env = {
            id: crypto.randomUUID(),
            name,
            url: action.url.trim(),
            tokenKey: action.tokenKey.trim(),
            projects: { [action.project]: alias },
          };

          const verified = await capabilities(env, alias, action.project);
          const list = store.state().environments;

          if (list.some((x) => x.name.toLowerCase() === name.toLowerCase()))
            throw Error("An environment already has that name.");
          store.setEnvironments([
            ...list,
            { ...env, capabilities: { [action.project]: verified } },
          ]);

          return { id: env.id };
        },

        BindRunner: async (action) => {
          const env = find(action.environment),
            alias = action.alias.trim();

          project(action.project);

          const verified = alias
            ? await capabilities(env, alias, action.project)
            : null;

          if (active(env.id, action.project))
            throw Error("Wait for active runs to finish.");

          const projects = { ...find(env.id).projects },
            caps = { ...find(env.id).capabilities };

          if (verified) caps[action.project] = verified;
          else delete caps[action.project];

          if (alias) projects[action.project] = alias;
          else delete projects[action.project];
          store.setEnvironments(
            store
              .state()
              .environments.map((e) =>
                e.id === env.id ? { ...e, projects, capabilities: caps } : e,
              ),
          );

          return { id: env.id };
        },

        DeleteRunner: async (action) => {
          if (active(action.environment))
            throw Error("Wait for active runs to finish.");
          store.setEnvironments(
            state.environments.filter((e) => e.id !== action.environment),
          );

          return { id: "" };
        },

        CheckRunner: async (action) => {
          const { env, p, alias } = target(action);

          requestText(action.prompt, action.attachments);

          if (sessionCommand(action.prompt) && !action.attachments?.length)
            throw Error("Use session commands in an existing conversation.");
          verify(action.attachments ?? []);

          if (
            action.model &&
            !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,99}$/.test(action.model)
          )
            throw Error("Invalid model name.");
          const info = await describe(env, alias);

          if (
            checkObjective(action.prompt, action.provider) &&
            (!action.direct || !info.goals)
          )
            throw Error("Use a direct agent on a runner with goal support.");
          const permission = action.permission ?? "standard";

          if (
            info.permissionModes
              ? !info.interactive || !info.permissionModes.includes(permission)
              : permission !== "standard"
          )
            throw Error(
              "This runner does not offer the selected permission mode. Refresh the environment.",
            );

          if (
            !info.interactive &&
            (action.attachments?.length || action.prompt.length > 16000)
          )
            throw Error(
              "Update the runner to send attachments and longer messages.",
            );

          if (!action.direct) {
            if (
              !p.factory ||
              !info.factory ||
              fingerprint(p.factory) !== info.fingerprint
            )
              throw Error(
                "Factory definitions differ. Sync the checkouts or choose Direct agent.",
              );

            if (info.warning) throw Error(info.warning);
          }

          if (
            action.provider === "example" ||
            (action.direct && action.provider === "factory") ||
            (action.provider !== "factory" &&
              !info.agents.includes(action.provider))
          )
            throw Error(
              "Choose an installed agent. Available on this runner: " +
                (info.agents.join(", ") || "none"),
            );

          for (const [token, item] of approvals)
            if (item.expires < Date.now()) approvals.delete(token);

          const models = store.state().models;

          const plan = {
            ...info,
            permission,
            options: {
              nativeSessions: !!(
                info.nativeSessions &&
                action.direct &&
                models.nativeSessions
              ),
              streamCodex: !!models.streamCodex,
              steerClaude: !!models.steerClaude,
            },
            ...attachmentFields(action.attachments ?? []),
            token: crypto.randomUUID(),
            environment: env.id,
            provider: action.provider,
            model: action.model,
            direct: action.direct,
          };

          approvals.set(plan.token, {
            check: action,
            plan,
            expires: Date.now() + 300000,
          });

          return { id: p.id, remotePlan: plan };
        },

        StartRunner: async (action) => {
          const approval = approvals.get(action.token);
          approvals.delete(action.token);

          if (!approval || approval.expires < Date.now())
            throw Error("Review your request again.");
          const { check, plan } = approval;
          const { env, p, alias } = target(check);

          if (
            alias !== plan.project ||
            (!check.direct && fingerprint(p.factory) !== plan.fingerprint)
          )
            throw Error("Project changed. Review it again.");

          const id = "remote-" + crypto.randomUUID(),
            now = Date.now(),
            prompt = requestText(check.prompt.trim(), check.attachments);

          const { provider, model, direct } = check;

          const { files, receipts } = await transfer(
            call,
            transfers,
            env,
            id,
            alias,
            check.attachments ?? [],
          );

          if (target(check).alias !== alias)
            throw Error("The remote destination changed.");
          const join = joinGroup(store.state().runs, check.draftGroup, now);
          store.save(
            join({
              id,
              remote: {
                interactive: !!plan.interactive,
                ...modeFields(plan.permissionModes),
                files: receipts,
                name: env.name,
                environment: env.id,
                project: alias,
                version: 0,
                notice: "Sending to runner…",
              },
              permission: plan.permission ?? "standard",
              title: prompt.split("\n")[0].slice(0, 64),
              project: p.id,
              created: now,
              updated: now,
              archived: false,
              cwd: "",
              base: plan.head,
              branch: plan.branch,
              diff: "",
              provider,
              model,
              stage: "",
              factory: direct ? chatFactory(provider) : p.factory!,
              status: "running",
              entries: [
                {
                  stage: "",
                  kind: "request",
                  ...attachmentFields(check.attachments ?? []),
                  text: prompt,
                  time: now,
                  duration: 0,
                },
              ],
            }),
          );

          try {
            const start = {
              options: plan.options ?? {
                streamCodex: false,
                steerClaude: false,
              },
              ...attachmentFields(files),
              project: alias,
              id,
              head: plan.head,
              revision: plan.revision,
              prompt,
              provider,
              model,
              direct,
            };

            const request = plan.permissionModes
              ? RunnerRequest.cases.StartControlled.make({
                  ...start,
                  permission: plan.permission ?? "standard",
                })
              : RunnerRequest.cases.Start.make(start);

            apply(id, await call(env, request));
            watch(id);
          } catch (error) {
            const run = store.get(id);
            store.save({
              ...run,
              status: "interrupted",
              remote: {
                ...run.remote!,
                notice:
                  "Submission unconfirmed. Refresh before retrying. " +
                  explain(error),
              },
            });
          }

          return { id };
        },

        Start: input,
        ReplyQuestion: input,
        Steer: input,
        Queue: input,
        Goal: input,
        RestartSession: input,
        SetPermission: input,
        DecidePermission: input,
        Stop: syncAction,
        Answer: syncAction,
        RefreshRunner: syncAction,
      },
      () => {
        throw Error("Unsupported remote action.");
      },
    );
  }

  async function syncAction(
    action: Extract<Action, { _tag: "Stop" | "Answer" | "RefreshRunner" }>,
  ) {
    try {
      await sync(
        action.id,
        Action.guards.RefreshRunner(action) ? undefined : action,
      );
    } catch (error) {
      channels.permissions.relay(action.id, []);
      throw error;
    }

    watch(action.id);

    return { id: action.id };
  }

  async function skills(
    project: string,
    id: string,
    { environment, provider }: SkillTarget,
  ) {
    const { env, alias } = target({ project, environment }, true);

    if (id) {
      const run = store.get(id);

      if (
        run.project !== project ||
        !run.remote?.interactive ||
        run.remote.environment !== environment ||
        run.remote.project !== alias
      )
        throw Error("Choose a paired workspace.");
    }

    const request = RunnerRequest.cases.Skills.make({
      project: alias,
      id,
      provider,
    });

    try {
      return S.decodeUnknownSync(Skills)(await call(env, request));
    } catch {
      throw Error(
        "Could not list skills. Check the runner connection and version.",
      );
    }
  }

  async function models(
    project: string,
    environment: string,
    refresh: boolean,
    acp?: AcpLookup,
  ) {
    const { env, alias } = target({ project, environment }, true);

    return S.decodeUnknownSync(Discovery)(
      await call(
        env,
        RunnerRequest.cases.Models.make({
          project: alias,
          refresh,
          ...(acp ? { acp } : undefined),
        }),
      ),
    );
  }

  function workspaceTarget(run: Run, read = false) {
    const remote = run.remote;

    if (
      !remote?.interactive ||
      !remote.version ||
      !run.paired?.workspace ||
      run.archived
    )
      throw Error("Enable workspace access and refresh this thread first.");

    const { env, alias } = target(
      {
        project: run.project,
        environment: remote.environment,
      },
      read,
    );

    if (alias !== remote.project) throw Error("The paired checkout changed.");

    return {
      env,
      remote,
      request: { project: alias, id: run.id, version: remote.version },
    };
  }

  async function script(action: Extract<ProjectRequest, { _tag: "Run" }>) {
    const run = store.get(action.thread);
    const { env, request } = workspaceTarget(run);
    const settings = store.state().scripts?.[run.project];
    const script = settings?.items.find((s) => s.id === action.script);

    if (
      !script ||
      !run.paired?.actions ||
      run.project !== action.project ||
      settings?.revision !== action.revision ||
      (run.workspaceVersion ?? "") !== action.workspace
    )
      throw Error("Review the remote action and checkout again.");

    const slot = S.decodeUnknownSync(Slot)(
      await call(env, RunnerRequest.cases.Script.make({ ...request, script })),
    );

    return ProjectReply.cases.Run.make({ slot, thread: run.id, preview: "" });
  }

  async function workspace(
    action: WorkspaceCommand,
    remove: (id: string) => void,
  ) {
    const parent = store.get(action.id),
      { env, remote, request } = workspaceTarget(
        parent,
        Action.guards.Files(action) && !("revision" in action.request),
      );

    if (
      ("version" in action && action.version !== parent.updated) ||
      ("expected" in action &&
        action.expected !==
          (Action.guards.CheckFolder(action)
            ? workspaceStamp(parent)
            : branchPoint(parent, "reply" in action ? action.reply : null)))
    )
      throw Error("Refresh the remote workspace first.");

    if (Action.guards.Rewind(action)) {
      store.save({
        ...parent,
        remote: { ...remote, pendingRewind: action.token },
      });
    }

    const result = S.decodeUnknownSync(WorkspaceResult)(
      await call(
        env,
        RunnerRequest.cases.Workspace.make({ ...request, action }),
      ),
    );

    const { id } = result;

    if (Action.isAnyOf(["SideChat", "Delegate", "BranchThread"])(action)) {
      if (
        !/^remote-[a-f0-9-]{36}$/.test(id) ||
        store.state().runs.some((r) => r.id === id)
      )
        throw Error("Unexpected remote child.");

      const data = await call(
        env,
        RunnerRequest.cases.Status.make({ project: remote.project, id }),
      );

      const {
        permissionModes,
        approvals: jobs,
        control,
        preview,
        ...snapshot
      } = S.decodeUnknownSync(RunnerSnapshot)(data);

      const child = restoreFiles(snapshot, remote.files);
      validatePermissions(
        child,
        !!remote.permissionModes,
        permissionModes,
        jobs,
      );

      if (
        child.id !== id ||
        !child.paired?.workspace ||
        child.remote ||
        child.cloud ||
        child.design ||
        child.provider === "example" ||
        child.entries.some((e) => e.proposal) ||
        (Action.guards.SideChat(action)
          ? child.sideChat?.parent
          : child.origin?.thread) !== parent.id
      )
        throw Error("Unexpected child thread.");
      store.save({
        ...child,
        cwd: "",
        instructions: "",
        project: parent.project,
        remote: { ...remote, version: child.updated, notice: "" },
      });
      channels.permissions.relay(id, jobs ?? []);
      channels.steering.relay(id, control);
      channels.streams.relay(child, preview);
      watch(id);

      return { id };
    }

    if (id !== parent.id) throw Error("Unexpected workspace result.");

    if (Action.guards.DeleteSide(action)) remove(id);

    if (Action.guards.Rewind(action) || Action.guards.CheckFolder(action)) {
      generations.set(id, (generations.get(id) ?? 0) + 1);
      apply(
        id,
        await call(
          env,
          RunnerRequest.cases.Status.make({ project: remote.project, id }),
        ),
        Action.guards.Rewind(action),
      );
    }

    if (result.rewindPlan)
      return {
        ...result,
        rewindPlan: {
          ...result.rewindPlan,
          attachments:
            parent.entries[result.rewindPlan.index]?.attachments ?? [],
        },
      };

    return result;
  }

  async function preview(id: string, port: number, path: string) {
    const { env, remote } = workspaceTarget(store.get(id));

    return S.decodeUnknownSync(Resource)(
      await call(
        env,
        RunnerRequest.cases.Preview.make({
          id,
          project: remote.project,
          port,
          path,
        }),
      ),
    );
  }

  return {
    document: (id: string) => workspaceTarget(store.get(id), true),
    preview,
    workspace,
    script,
    handle,
    watch,
    channels,
    transfers,
    skills,
    models,
    call,
    target,
  };
}
