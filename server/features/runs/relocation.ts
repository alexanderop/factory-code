import {
  Action,
  scratchId,
  emptyQueue,
  type Project,
  type Run,
} from "../../../shared/contracts.ts";
import {
  MoveTarget,
  sharedRoot,
  movable,
  canCheckFolder,
  workspaceStamp,
  destination,
} from "../../../shared/relocation.ts";
import { projectImpact } from "../../../shared/projectManagement.ts";
import type { Store, ProjectFiles, Execution } from "../../ports.ts";
import { chatFactory } from "../../domain/chatFactory.ts";
import { entry, append } from "./events.ts";

type Change = Extract<
  Action,
  { _tag: "MoveThread" | "CheckFolder" | "RelocateProject" }
>;

export function relocation(
  store: Store,
  files: ProjectFiles,
  workers: Execution,
  publishing: ReadonlySet<string>,
) {
  return (action: Change) => {
    const { projects, runs, providers } = store.state();
    const defaults = store.currentDefaults();

    function transfer(
      threads: readonly Run[],
      p: Project,
      cwd: string,
      base: string,
      instructions: string,
      replace?: Project,
    ) {
      if (p.problem && p.problem !== p.factoryProblem) throw Error(p.problem);

      if (
        runs.some(
          (r) =>
            r.cwd === cwd &&
            (r.status === "running" ||
              r.status === "waiting" ||
              publishing.has(r.id)),
        )
      )
        throw Error(
          "Wait for active work in the destination folder to finish.",
        );

      const parents = new Set(threads.map((t) => t.id));

      const related = runs.filter(
        (t) =>
          t.sideChat && parents.has(t.sideChat.parent) && !parents.has(t.id),
      );

      const next = [...threads, ...related].map((old) => {
        if (
          old.status === "running" ||
          old.status === "waiting" ||
          publishing.has(old.id)
        )
          throw Error("Wait for all threads using this folder to finish.");
        const { design: _design, checkoutPull: _checkout, ...rest } = old;

        const provider =
          old.provider === "factory"
            ? providers.includes("codex")
              ? "codex"
              : "claude-code"
            : old.provider;

        const q = old.queue ?? emptyQueue;

        const queue = {
          paused: q.items.length > 0,
          revision: q.revision + 1,
          items: q.items.map((item) =>
            item.provider === "factory"
              ? { ...item, provider, model: "" }
              : item,
          ),
        };

        const checkpoints =
          old.checkpoints?.map((point) =>
            point.cwd ? point : { ...point, cwd: old.cwd },
          ) ?? [];

        return append(
          rest,
          entry(
            "",
            "log",
            "Workspace changed from " +
              old.cwd +
              " to " +
              cwd +
              ". Files stayed in place.",
          ),
          {
            project: p.id,
            cwd,
            base,
            branch: p.branch,
            folder: !!p.folder,
            inPlace: true,
            provider,
            model: old.provider === "factory" ? "" : old.model,
            factory: chatFactory(provider),
            inherited: false,
            instructions,
            instructionSource: p.instructionSource ?? "",
            stage: "",
            diff: "",
            missing: false,
            workspaceVersion: crypto.randomUUID(),
            sidebarVersion: crypto.randomUUID(),
            watches: [],
            queue,
            checkpoints,
          },
        );
      });

      store.saveAll(next, replace);

      return action.id;
    }

    if (Action.guards.RelocateProject(action)) {
      const source = projects.find((p) => p.id === action.id);
      const impact = projectImpact(store.state(), action.id);

      if (!source || source.example || action.expected !== impact.expected)
        throw Error("Project changed. Review the project folder again.");

      if (
        impact.active ||
        runs.some((r) => r.project === source.id && publishing.has(r.id))
      )
        throw Error("Stop active runs first.");

      const { project: local, base } = files.destinationFolder(
        files.resolvePath(action.path),
        source.id,
      );

      if (
        projects.some((p) => p.path === local.path) ||
        runs.some((r) => r.cwd === local.path)
      )
        throw Error("Choose a folder that is not already in use.");

      if (!!source.folder !== !!local.folder)
        throw Error(
          source.folder
            ? "Choose another plain folder."
            : "Choose another Git repository.",
        );
      const { project, instructions } = files.effective(local, defaults);

      const id = transfer(
        runs.filter((r) => sharedRoot(r, source)),
        project,
        local.path,
        base,
        instructions,
        local,
      );

      const daily = store.state().daily;

      if (daily && impact.jobs)
        store.setDaily({
          ...daily,
          revision: daily.revision + 1,
          jobs: daily.jobs.map((job) =>
            job.project === id ? { ...job, enabled: false } : job,
          ),
        });

      return id;
    }

    const run = store.get(action.id);
    const source = projects.find((p) => p.id === run.project);
    const shared = sharedRoot(run, source);

    if (
      !(Action.guards.CheckFolder(action)
        ? canCheckFolder(run)
        : movable(run)) ||
      publishing.has(run.id) ||
      workspaceStamp(run) !== action.expected
    )
      throw Error(
        "Thread changed. Reopen the move dialog when the thread is idle.",
      );

    if (Action.guards.CheckFolder(action)) {
      if (!run.missing || !workers.available?.(run))
        throw Error("The workspace folder is still unavailable.");
      store.save(
        append(run, entry("", "log", "Workspace restored at " + run.cwd), {
          missing: false,
        }),
      );

      return run.id;
    }

    return MoveTarget.match(action.target, {
      Scratch: () => {
        if (run.project === scratchId && !run.missing)
          throw Error("Already in a scratch folder.");
        const p = files.scratch(defaults);

        if (p.problem) throw Error(p.problem);
        const cwd = files.openFolder(p, crypto.randomUUID(), run.title);

        return transfer(
          [run],
          p,
          cwd,
          "",
          defaults.enabled ? "Global CLAUDE.md\n" + defaults.text.trim() : "",
        );
      },
      Project: ({ id, path, revision }) => {
        const target = projects.find((p) => p.id === id);

        if (
          !target ||
          !destination(run, target) ||
          target.path !== path ||
          target.revision !== revision
        )
          throw Error("Choose a current destination project.");
        const { project: local, base } = files.destinationFolder(path, id);
        const { project: p, instructions } = files.effective(local, defaults);

        if (
          p.revision !== revision ||
          p.path !== path ||
          p.branch !== target.branch ||
          !!p.folder !== !!target.folder
        )
          throw Error(
            "Destination changed. Refresh the project before moving.",
          );

        return transfer([run], p, path, base, instructions);
      },
      Folder: ({ path, shared: all }) => {
        if (!run.missing || all !== shared || (all && source?.example))
          throw Error("Review the missing workspace again.");

        const { project: local, base } = files.destinationFolder(
          files.resolvePath(path),
          run.project,
        );

        if (
          local.path === run.cwd ||
          projects.some((p) => p.path === local.path) ||
          runs.some((r) => r.cwd === local.path)
        )
          throw Error(
            "Choose an unused replacement folder or move to an existing project.",
          );

        if (run.project === scratchId && !local.folder)
          throw Error(
            "Add the Git project first, then move this thread to it.",
          );

        if (all && !!local.folder !== !!source?.folder)
          throw Error(
            "Choose the same type of folder or move to a different project.",
          );
        const { project: p, instructions } = files.effective(local, defaults);

        return transfer(
          all ? runs.filter((r) => sharedRoot(r, source)) : [run],
          p,
          p.path,
          base,
          instructions,
          all ? local : undefined,
        );
      },
    });
  };
}
