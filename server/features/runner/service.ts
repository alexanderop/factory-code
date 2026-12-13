import { Effect, Schedule, Schema as S, type Scope } from "effect";
import {
  RemoteInfo,
  Run,
  permitted,
  Action,
  type RemotePlan,
} from "../../../shared/contracts.ts";
import { RunnerRequest } from "../../../shared/runner.ts";
import { fingerprint, validAlias } from "./protocol.ts";
import type { Store, Inspect, RunnerClient, Connection } from "../../ports.ts";
import { explain } from "../../domain/errors.ts";
import { chatFactory } from "../../domain/chatFactory.ts";

type Check = Extract<Action, { _tag: "CheckRunner" }>;

type Approval = { check: Check; plan: RemotePlan; expires: number };

export function remoteRunner(
  store: Pick<Store, "state" | "get" | "save" | "setEnvironments">,
  scope: Scope.Scope,
  call: RunnerClient,
  inspect: Inspect,
) {
  const approvals = new Map<string, Approval>();
  const watching = new Set<string>();

  const find = (id: string) => {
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

  function target(check: Check) {
    const env = find(check.environment),
      p = project(check.project);

    const alias = env.projects[p.id];

    if (!alias || p.problem || !permitted(p.factory, env.name))
      throw Error("This environment is unavailable for the project.");

    return { env, p, alias };
  }

  function apply(id: string, data: S.Json) {
    const fresh = S.decodeUnknownSync(Run)(data);

    const prev = store.get(id),
      remote = prev.remote!;

    if (
      fresh.entries.some((e) => e.proposal) ||
      fresh.id !== id ||
      fresh.remote ||
      fresh.cloud ||
      fresh.design ||
      fresh.provider !== prev.provider ||
      fresh.entries[0]?.text !== prev.entries[0]?.text
    )
      throw Error("Unexpected remote run.");

    if (
      remote.version > fresh.updated ||
      (remote.version === fresh.updated && !remote.notice)
    )
      return;

    const run: Run = {
      ...fresh,
      id,
      project: prev.project,
      created: prev.created,
      title: prev.title,
      archived: prev.archived,
      updated: Math.max(prev.updated + 1, Date.now()),
      cwd: "",
      instructions: "",
      remote: { ...remote, version: fresh.updated, notice: "" },
    };

    store.save(run);
  }

  function notice(id: string, message: string) {
    const run = store.get(id);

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
      ? { ...action, project, version: remote.version }
      : action
        ? { ...action, project }
        : RunnerRequest.cases.Status.make({ id, project });

    const result = await call(find(remote.environment), request, signal);

    if (!signal?.aborted) apply(id, result);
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
            schedule: Schedule.spaced("3 seconds"),
            while: (again) => again,
          }),
          Effect.ensuring(Effect.sync(() => watching.delete(id))),
        ),
        scope,
      ),
    );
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

          if (!action.prompt.trim() || action.prompt.length > 16000)
            throw Error("Enter up to 16,000 characters.");

          if (
            action.model &&
            !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,99}$/.test(action.model)
          )
            throw Error("Invalid model name.");
          const info = await describe(env, alias);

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

          const plan = {
            ...info,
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
            prompt = check.prompt.trim();

          const { provider, model, direct } = check;
          store.save({
            id,
            remote: {
              name: env.name,
              environment: env.id,
              project: alias,
              version: 0,
              notice: "Sending to runner…",
            },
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
                text: prompt,
                time: now,
                duration: 0,
              },
            ],
          });

          try {
            apply(
              id,
              await call(
                env,
                RunnerRequest.cases.Start.make({
                  project: alias,
                  id,
                  head: plan.head,
                  revision: plan.revision,
                  prompt,
                  provider,
                  model,
                  direct,
                }),
              ),
            );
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
    await sync(
      action.id,
      Action.guards.RefreshRunner(action) ? undefined : action,
    );
    watch(action.id);

    return { id: action.id };
  }

  return { handle, watch };
}
