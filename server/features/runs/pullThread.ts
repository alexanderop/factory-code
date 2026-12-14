import { defaultPermission } from "../../../shared/permissions.ts";
import type { Action, Run } from "../../../shared/contracts.ts";
import { localFactoryReady } from "../../../shared/contracts.ts";
import { checkChoice, modelOptions } from "../../../shared/models.ts";
import { chatFactory } from "../../domain/chatFactory.ts";
import type { Store, ProjectFiles, GitHubApi } from "../../ports.ts";
import { entry } from "./events.ts";

type Prepare = Extract<Action, { _tag: "PreparePull" }>;

export async function pullThread(
  store: Store,
  files: ProjectFiles,
  github: GitHubApi,
  action: Prepare,
) {
  const { pull, provider, model, direct } = action;

  if (provider === "example" || (direct && provider === "factory"))
    throw Error("Choose a local agent.");
  checkChoice(action);

  function source() {
    const old = store.state().projects.find((p) => p.id === action.project);

    if (!old) throw Error("Choose a registered project.");

    if (
      action.pullActionRevision !== undefined &&
      store.state().scripts?.[old.id]?.revision !== action.pullActionRevision
    )
      throw Error(
        "Project actions changed. Review the commands before creating this worktree.",
      );
    const local = files.inspect(old.id, old.path, old.example);
    const current = files.effective(local, store.currentDefaults());
    const p = current.project;

    if (
      p.revision !== action.revision ||
      old.branch !== p.branch ||
      (p.problem && !(direct && p.problem === p.factoryProblem))
    ) {
      store.put(local);
      throw Error("Project settings changed. Review them before continuing.");
    }

    if (!direct && (!localFactoryReady(p) || p.factory?.warning))
      throw Error("Choose a local factory or switch to a direct thread.");

    return current;
  }

  const previous = source();
  const title = await files.preparePull(previous.project.path, pull, github);
  const { project, instructions } = source();

  if (project.path !== previous.project.path)
    throw Error("This project moved. Refresh it first.");
  const factory = direct ? chatFactory(provider) : project.factory;

  if (!factory) throw Error("Missing local factory.");
  const id = crypto.randomUUID();

  if (
    action.original &&
    (action.pullActionRevision !== undefined ||
      store.state().runs.some((r) => r.cwd === project.path))
  )
    throw Error(
      "Use a separate worktree when the original folder has a thread or automatic actions.",
    );

  const workspace = action.original
    ? files.checkoutOriginal(project, id, pull.head)
    : files.checkout(project, id, pull.head);

  if (action.original)
    store.put(files.inspect(project.id, project.path, project.example));
  const now = Date.now();

  const run: Run = {
    id,
    ...workspace,
    checkoutPull: pull,
    permission: defaultPermission(store.state().threadSettings, project.id),
    project: project.id,
    provider,
    model,
    ...modelOptions(action.effort, action.speed),
    factory,
    inherited: !direct && !!project.inherited,
    instructions,
    instructionSource: project.instructionSource ?? "",
    title: ("#" + pull.number + " · " + title).slice(0, 100),
    stage: "",
    status: "ready",
    diff: "",
    archived: false,
    created: now,
    updated: now,
    entries: [
      {
        ...entry(
          "",
          "log",
          "Checked out " +
            pull.branch +
            " at " +
            pull.head.slice(0, 8) +
            (action.original
              ? " in the original folder."
              : " in a separate worktree."),
        ),
        pull: { repo: pull.repo, number: pull.number },
      },
    ],
  };

  store.save(
    action.pullActionRevision === undefined
      ? run
      : { ...run, pullActionRevision: action.pullActionRevision },
  );

  return { id };
}
