import { Schema as S } from "effect";
import { Task } from "../../shared/tasks.ts";
import { needsReview } from "../../shared/attention.ts";
import { visibleStatus } from "../../shared/factoryRun.ts";
import { preferredFactory } from "../../shared/factorySelection.ts";
import type { State } from "../../shared/contracts.ts";
import { Msg, set } from "../app/model.ts";

const Command = S.Struct({
  type: S.Literal("factory.navigate"),
  page: S.Literals([
    "defaults",
    "studio",
    "evaluations",
    "draft",
    "pstack",
    "thread",
    "task",
    "global",
  ]),
  path: S.String,
  prompt: S.String,
  id: S.String,
});

const isCommand = S.is(Command);

function hostOrigin() {
  if (typeof document === "undefined" || window.parent === window) return;

  return document.querySelector<HTMLMetaElement>('meta[name="factory-parent"]')
    ?.content;
}

export function factoryHost(emit: (message: Msg) => void) {
  const parent = hostOrigin();

  if (!parent) return;

  const receive = (event: MessageEvent<unknown>) => {
    if (
      event.source !== window.parent ||
      event.origin !== parent ||
      !isCommand(event.data)
    )
      return;
    const { page, path, prompt, id } = event.data;

    switch (page) {
      case "draft":
      case "pstack":
        if (path)
          emit(Msg.HostDraft({ path, prompt, pstack: page === "pstack" }));
        break;
      case "studio":
        emit(Msg.EditLocal());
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
        emit(Msg.Select({ id }));
        break;
      case "task":
        emit(Msg.OpenTask({ id }));
        break;
    }
  };

  window.addEventListener("message", receive);

  return {
    close: () => window.removeEventListener("message", receive),
    offline: () =>
      window.parent.postMessage({ type: "factory.offline" }, parent),
    publish(state: State) {
      const tasks = (state.tasks ?? []).map((task) => ({
        id: task.id,
        status: task.status,
        task: true,
        label: Task.guards.Evaluation(task)
          ? task.name + " · " + task.done + "/" + task.total
          : task.progress || "Design",
      }));

      const runs = state.runs
        .filter(
          (run) =>
            !run.archived &&
            (run.status === "running" || needsReview(run, state.approvals)),
        )
        .map((run) => ({
          id: run.id,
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
        }));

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
        { type: "factory.status", items: [...tasks, ...runs], projects },
        parent,
      );
    },
  };
}
