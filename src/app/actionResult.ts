import { Action, localFactoryReady } from "../../shared/contracts.ts";
import {
  choose,
  defaultsForm,
  fresh,
  modeFor,
  projectOf,
  type Model,
  type Msg,
} from "./model.ts";

export function actionResult(
  current: Model,
  { id, action, defaults, plan, remotePlan }: Extract<Msg, { _tag: "Done" }>,
): Model {
  const idle = { ...current, busy: false };
  const ready = { ...idle, error: "" };
  const closed = { ...ready, modal: "", note: "" };

  function environments() {
    const next = { ...ready, modal: "Environments" };

    if (current.runner === "local" || current.runner === "github") return next;

    return {
      ...next,
      runner: "local",
      ...modeFor(current, localFactoryReady(projectOf(current))),
    };
  }

  function stillEditing(target: string, prompt: string) {
    return (
      current.project === id &&
      !current.thread &&
      current.runner === target &&
      current.draft === prompt
    );
  }

  return Action.match(action, {
    Add: () => fresh(closed, id || closed.project),
    Archive: () => fresh(closed, id || closed.project),
    Rename: () => closed,
    Refresh: () => closed,
    Stop: () => closed,
    Answer: () => closed,
    SaveDefaults: () => closed,
    Remove: (removed) =>
      fresh(
        {
          ...closed,
          edits: closed.edits.filter((e) => e.id !== removed.id),
          projectFilter: "",
        },
        "",
      ),
    AttachHtml: () => ({
      ...closed,
      section: "Activity",
      html: "",
      expanded: "",
      codeIndex: "",
    }),
    CreateGlobal: () => ({
      ...closed,
      defaultsRevision: defaults.revision,
      modal: "Global defaults",
    }),
    ReloadDefaults: () => ({
      ...closed,
      ...defaultsForm(defaults),
      modal: "Global defaults",
    }),
    FactoryEdit: ({ save }) =>
      save
        ? {
            ...closed,
            edits: closed.edits.filter((e) => e.id !== id),
            studioTab: "Saved",
          }
        : { ...closed, studioTab: "Review" },
    Start: ({ design }) =>
      choose(
        { ...closed, draft: design ? closed.draft : "", filter: "Threads" },
        id,
      ),
    ConnectRunner: () => ({ ...ready, modal: "Environments" }),
    BindRunner: environments,
    DeleteRunner: environments,
    RefreshRunner: () => ready,
    RefreshCloud: () => ready,
    CheckRunner: ({ environment, prompt }) =>
      !current.modal && stillEditing(environment, prompt)
        ? { ...ready, remotePlan, modal: "Confirm remote run" }
        : idle,
    CheckCloud: ({ prompt }) =>
      stillEditing("github", prompt)
        ? { ...ready, cloudPlan: plan, modal: "Confirm GitHub Actions" }
        : idle,
    StartRunner: ({ token }) =>
      current.remotePlan?.token === token &&
      current.modal === "Confirm remote run"
        ? choose({ ...ready, modal: "", draft: "", filter: "Threads" }, id)
        : idle,
    StartCloud: ({ token }) =>
      current.cloudPlan?.token === token &&
      current.modal === "Confirm GitHub Actions"
        ? choose({ ...closed, draft: "", filter: "Threads" }, id)
        : idle,
  });
}
