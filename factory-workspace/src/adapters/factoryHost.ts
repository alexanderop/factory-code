import { Schema as S } from "effect";
import { Task, taskTitle } from "../../shared/tasks.ts";
import { needsReview } from "../../shared/attention.ts";
import { visibleStatus } from "../../shared/factoryRun.ts";
import {
  preferredFactory,
  sourceRevision,
  selectFactory,
} from "../../shared/factorySelection.ts";
import {
  Action,
  FactorySource,
  localFactoryReady,
  runnerTrusted,
  type Reply,
  type State,
} from "../../shared/contracts.ts";
import { Msg, set } from "../app/model.ts";

const Launch = S.Struct({
  type: S.Literal("factory.start"),
  key: S.NonEmptyString,
  path: S.NonEmptyString,
  prompt: S.NonEmptyString,
  source: FactorySource,
});

const isLaunch = S.is(Launch);

type Request = (
  action: Action,
  draftKey: string | undefined,
  signal: AbortSignal,
) => Promise<typeof Reply.Type>;

async function start(
  input: typeof Launch.Type,
  request: Request,
  signal: AbortSignal,
) {
  const { path, prompt, source } = input;

  const { state, id } = await request(
    Action.cases.Add.make({ path }),
    undefined,
    signal,
  );

  const base = state.projects.find((p) => p.id === id);

  if (!base || base.folder || base.example)
    throw Error("Open a local Git project to run a factory.");
  const project = selectFactory(base, state.defaults, state.pstack, source);

  if (project.problem || !localFactoryReady(project))
    throw Error(
      project.problem ||
        project.factoryProblem ||
        project.factory?.warning ||
        "Choose a factory that supports local runs.",
    );

  if (project.factory?.sketchcastRunner && !runnerTrusted(project))
    throw Error(
      "Open the factory draft and enable the local project runner before sending.",
    );

  const action = Action.cases.Start.make({
    project: id,
    revision: base.revision,
    from: "",
    direct: false,
    provider: "factory",
    model: "",
    prompt,
    factorySelection: {
      source,
      revision: sourceRevision(base, state.defaults, source, state.pstack),
    },
  });

  const result = await request(action, "t3/" + id, signal);

  if (!result.id) throw Error("Check Agent activity to confirm delivery.");

  return result.id;
}

const Command = S.Struct({
  type: S.Literal("factory.navigate"),
  page: S.Literals([
    "defaults",
    "studio",
    "evaluations",
    "draft",
    "thread",
    "task",
    "global",
  ]),
  source: S.NullOr(FactorySource),
  path: S.String,
  prompt: S.String,
  id: S.String,
});

const isCommand = S.is(Command);

export function hostOrigin() {
  if (typeof document === "undefined" || window.parent === window) return;

  return document.querySelector<HTMLMetaElement>('meta[name="factory-parent"]')
    ?.content;
}

export function factoryHost(emit: (message: Msg) => void, request: Request) {
  const parent = hostOrigin();

  if (!parent) return;

  const controller = new AbortController();
  let snapshot: State | undefined;
  let selected = "";

  const select = () => {
    if (!selected || !snapshot?.runs.some((run) => run.id === selected)) return;
    emit(Msg.Select({ id: selected }));
    selected = "";
  };

  const receive = (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent || event.origin !== parent) return;

    if (isLaunch(event.data)) {
      const { key } = event.data;

      const reply = (id: string, error: string) =>
        window.parent.postMessage(
          { type: "factory.started", key, id, error },
          parent,
        );

      void start(event.data, request, controller.signal).then(
        (id) => reply(id, ""),
        (error) =>
          reply("", error instanceof Error ? error.message : String(error)),
      );

      return;
    }

    if (!isCommand(event.data)) return;
    const { page, path, prompt, id, source } = event.data;
    selected = "";

    switch (page) {
      case "draft":
        if (path) emit(Msg.HostDraft({ path, prompt, source, studio: false }));
        break;
      case "studio":
        if (path)
          emit(
            Msg.HostDraft({
              path,
              prompt: "",
              source: "project",
              studio: true,
            }),
          );
        else emit(Msg.EditLocal());
        break;
      case "global":
        emit(Msg.EditGlobal());
        break;
      case "defaults":
        emit(set("modal", "Global defaults"));
        break;
      case "evaluations":
        emit(set("modal", "Evaluations"));
        break;
      case "thread":
        selected = id;
        select();
        break;
      case "task":
        emit(Msg.OpenTask({ id }));
        break;
    }
  };

  window.addEventListener("message", receive);

  return {
    close: () => {
      controller.abort();
      window.removeEventListener("message", receive);
    },
    offline: () =>
      window.parent.postMessage({ type: "factory.offline" }, parent),
    publish(state: State) {
      snapshot = state;
      select();
      const byId = new Map(state.projects.map((p) => [p.id, p]));

      const tasks = (state.tasks ?? []).map((task) => ({
        id: task.id,
        project: byId.get(task.project)?.name ?? "",
        updated: task.started,
        attention: task.status === "failed" || task.status === "interrupted",
        active: true,
        status: task.status,
        task: true,
        label: Task.guards.Evaluation(task)
          ? task.name + " · " + task.done + "/" + task.total
          : task.progress || taskTitle(task),
      }));

      const runs = state.runs
        .filter((run) => !run.archived && run.status !== "ready")
        .map((run) => {
          const attention = needsReview(run, state.approvals);

          return {
            id: run.id,
            path: byId.get(run.project)?.path ?? "",
            factory: run.factory.path ? run.factory.name : "",
            project: byId.get(run.project)?.name ?? "",
            updated: run.updated,
            attention,
            active: run.status === "running" || attention,
            task: false,
            status: visibleStatus(
              run,
              state.approvals?.some((approval) => approval.id === run.id),
            ),
            label: [
              run.title,
              run.factory.steps.find((step) => step.id === run.stage)?.label,
            ]
              .filter(Boolean)
              .join(" · "),
          };
        });

      const items = [...tasks, ...runs]
        .sort((a, b) => b.updated - a.updated)
        .filter((item, index) => item.active || index < 50);

      const projects = state.projects
        .filter((p) => !p.example && !p.folder && !p.profile?.archived)
        .map((p) => {
          const saved = preferredFactory(p, state.defaults);

          if (saved === "pstack") return { path: p.path, name: "PStack" };

          if (saved === "direct") return { path: p.path, name: "" };

          const factory =
            saved === "global"
              ? state.defaults.factory
              : saved === "project" && p.inherited
                ? p.localFactory
                : p.factory;

          return { path: p.path, name: factory?.name ?? "" };
        });

      window.parent.postMessage(
        { type: "factory.status", items, projects },
        parent,
      );
    },
  };
}
