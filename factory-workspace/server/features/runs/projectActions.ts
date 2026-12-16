import {
  emptyScripts,
  issue,
  ProjectReply,
  ProjectRequest,
  type Script,
} from "../../../shared/projectActions.ts";
import type { Run } from "../../../shared/contracts.ts";
import type { Slot, ShellAction } from "../../../shared/terminal.ts";
import type { Store } from "../../ports.ts";
import { explain } from "../../domain/errors.ts";
import { append, entry } from "./events.ts";

interface ActionsHost {
  readScripts(root: string): readonly Script[];
  runScript(
    run: Run,
    script: Script,
    trigger: ShellAction["trigger"],
  ): { slot: Slot; done: Promise<number>; stop: () => void };
  stopOnSettle(id: string): Promise<number[]>;
}

function local(run: Run) {
  return (
    !run.remote &&
    !run.cloud &&
    !run.paired &&
    !run.id.startsWith("remote-") &&
    !run.sideChat &&
    !run.missing &&
    !run.archived
  );
}

export function projectActions(store: Store, busy: Set<string>) {
  let host: ActionsHost | undefined;

  const settings = (project: string) =>
    store.state().scripts?.[project] ?? emptyScripts;

  // A fork reuses its parent's folder. Only the owning thread runs automatic actions.
  const worktree = (run: Run) =>
    local(run) &&
    !run.origin &&
    !run.inPlace &&
    !run.folder &&
    !run.design &&
    (!run.checkoutPull ||
      run.pullActionRevision === settings(run.project).revision);

  let cleanup = Promise.resolve();

  function handle(request: ProjectRequest): ProjectReply {
    const runtime = host;

    if (!runtime) throw Error("Project actions are unavailable here.");
    const state = store.state();
    const project = state.projects.find((p) => p.id === request.project);

    if (!project) throw Error("Select a local project first.");

    if (ProjectRequest.guards.Import(request)) {
      return ProjectReply.cases.Import.make({
        items: runtime.readScripts(project.path),
      });
    }

    const current = settings(project.id);

    if (current.revision !== request.revision)
      throw Error("Project actions changed. Reopen Actions before continuing.");

    if (ProjectRequest.guards.Save(request)) {
      const problem = issue(request.items);

      if (problem) throw Error(problem);
      const next = { revision: current.revision + 1, items: request.items };
      store.setScripts({ ...state.scripts, [project.id]: next });

      return ProjectReply.cases.Save.make({ settings: next });
    }

    const run = store.get(request.thread);

    if (
      run.project !== project.id ||
      !local(run) ||
      (run.workspaceVersion ?? "") !== request.workspace
    )
      throw Error("This workspace changed. Reopen the thread.");
    const script = current.items.find((s) => s.id === request.script);

    if (!script) throw Error("Choose a saved action.");
    const { slot } = runtime.runScript(run, script, "manual");

    return ProjectReply.cases.Run.make({
      slot,
      thread: run.id,
      preview: script.autoOpenPreview ? script.previewUrl : "",
    });
  }

  async function setup(run: Run, signal?: AbortSignal, moved = false) {
    const allowed = (r: Run) =>
      moved ? local(r) && !!r.inPlace && !r.folder && !r.design : worktree(r);

    const runtime = host;

    if (!runtime || !allowed(run)) return;
    const plan = settings(run.project);

    for (const action of plan.items) {
      if (!action.runOnWorktreeCreate) continue;
      signal?.throwIfAborted();
      const current = store.get(run.id);

      if (
        settings(run.project).revision !== plan.revision ||
        !allowed(current) ||
        current.cwd !== run.cwd
      )
        throw Error(
          "Worktree setup changed. Check project actions before continuing.",
        );
      const job = runtime.runScript(current, action, "setup");
      store.save(
        append(
          current,
          entry(
            "",
            "log",
            action.name +
              " · Shell " +
              job.slot +
              (action.async
                ? " · Setup in background"
                : " · Waiting for setup"),
          ),
        ),
      );

      if (action.async) continue;
      signal?.addEventListener("abort", job.stop, { once: true });

      try {
        const code = await job.done;
        signal?.throwIfAborted();

        if (code !== 0)
          throw Error(
            action.name +
              " failed with exit code " +
              code +
              ". Inspect Shell " +
              job.slot +
              " before continuing.",
          );
      } finally {
        signal?.removeEventListener("abort", job.stop);
      }
    }
  }

  function settled(run: Run, runtime: ActionsHost) {
    const stopped = runtime.stopOnSettle(run.id);
    const actions = settings(run.project);

    if (!worktree(run) || !actions.items.some((s) => s.runOnSettle)) return;
    cleanup = cleanup
      .then(async () => {
        await stopped;

        for (const action of actions.items) {
          if (!action.runOnSettle) continue;

          if (
            host !== runtime ||
            settings(run.project).revision !== actions.revision
          )
            return;
          const state = store.state();
          const current = state.runs.find((r) => r.id === run.id);

          if (
            !current?.organization?.settled ||
            !worktree(current) ||
            current.cwd !== run.cwd ||
            state.runs.some(
              (r) =>
                r.cwd === run.cwd &&
                (busy.has(r.id) ||
                  r.status === "running" ||
                  r.status === "waiting"),
            )
          )
            return;
          busy.add(run.id);

          try {
            const job = runtime.runScript(current, action, "settle");
            await job.done;
          } finally {
            busy.delete(run.id);
          }
        }
      })
      .catch((error) => {
        if (host !== runtime) return;
        const current = store.state().runs.find((r) => r.id === run.id);

        if (current?.organization?.settled)
          store.save(
            append(
              current,
              entry("", "log", "Cleanup unavailable. " + explain(error)),
            ),
          );
      });
  }

  function connect(runtime: ActionsHost) {
    host = runtime;

    const read = () =>
      new Map(store.state().runs.map((r) => [r.id, !!r.organization?.settled]));

    let previous = read();

    const unsubscribe = store.subscribe(() => {
      const old = previous;
      previous = read();

      for (const run of store.state().runs) {
        if (
          !run.organization?.settled ||
          old.get(run.id) !== false ||
          !local(run)
        )
          continue;
        settled(run, runtime);
      }
    });

    return () => {
      unsubscribe();
      host = undefined;
    };
  }

  return { connect, handle, setup };
}
