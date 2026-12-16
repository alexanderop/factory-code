import { invocationFiles } from "../shared/stageDecisions.ts";
import { savedClarification, sketchcast } from "./adapters/sketchcast.ts";
import { waitForAnswers } from "./features/runs/questions.ts";
import {
  available,
  destinationFolder,
  checkFolder,
  scratchProject,
  plainProject,
  openFolder,
  promote,
  initializeGit,
} from "./adapters/projects/scratch.ts";
import { exportSession, prepareSession } from "./adapters/sessionTransfer.ts";
import { lstatSync, readdirSync } from "node:fs";
import { scratchId } from "../shared/contracts.ts";
import { agentStarted } from "./adapters/listeners.ts";
import { accountId, withAccount } from "./adapters/accounts.ts";
import { recordTools } from "./adapters/toolRecords.ts";
import {
  preparePull,
  checkPullPush,
  syncPull,
} from "./adapters/pullCheckout.ts";
import { modelWindow } from "./adapters/agents/discovery.ts";
import { historyBudget } from "./domain/history.ts";
import { rewindFiles } from "./adapters/rewind.ts";
import {
  names,
  repository,
  snapshot,
  turnPatch,
} from "./adapters/checkpoints.ts";
import { uploads } from "./adapters/uploads.ts";
import { createProject } from "./adapters/projects/create.ts";
import { worktreeFiles } from "./adapters/files.ts";
import { review, push, fastForward, connectOrigin } from "./adapters/git.ts";
import { Effect, Layer } from "effect";
import { openStore } from "./adapters/sqlite.ts";
import { github } from "./adapters/github.ts";
import { agent, installed } from "./adapters/agents/cli.ts";
import {
  changes,
  cleanWorktree,
  resolvePath,
  inspect,
  checkout,
  checkoutOriginal,
} from "./adapters/workspace.ts";
import {
  createGlobal,
  effective,
  writeInstructions,
} from "./adapters/projects/defaults.ts";
import { editFactory } from "./adapters/projects/studio.ts";
import { runnerClient } from "./adapters/runner-client.ts";
import {
  Engine,
  Storage,
  Projects,
  Workers,
  GitHub,
  Runner,
  type Dependencies,
} from "./application.ts";
import type { Agent } from "./ports.ts";

export function localAdapters(
  home: string,
  tokens: ReadonlyMap<string, string>,
  invoke: Agent = agent,
): Omit<Dependencies, "store"> {
  const storage = uploads(home);

  return {
    files: {
      cleanWorktree: (run) => cleanWorktree(home, run),
      exportSession: (run) => exportSession(home, run),
      prepareSession: (archive) => prepareSession(home, archive),
      scratch: (defaults) => scratchProject(home, defaults),
      plainProject: (dir) => plainProject(home, dir),
      destinationFolder: (dir, id) => destinationFolder(home, dir, id),
      openFolder,
      promote,
      initializeGit,
      preparePull,
      checkPullPush,
      syncPull,
      checkoutOriginal,
      verifyUploads: storage.verify,
      review: (run, request) =>
        review(run, request, (index) => turnPatch(home, run, index)),
      push,
      fastForward,
      connectOrigin,
      worktreeFiles,
      createProject: (name, source, parent) =>
        createProject(home, name, source, parent),
      inspect,
      resolvePath,
      createGlobal,
      writeInstructions,
      editFactory,
      effective,
      checkout: (project, id, base, options) =>
        checkout(home, project, id, base, options),
    },
    workers: {
      sketchcast: sketchcast(home),
      folderStamp(run) {
        // Only a private, still empty scratch folder can be verified without Git.
        if (run.project !== scratchId || readdirSync(run.cwd).length) return;
        const stat = lstatSync(run.cwd);

        if (stat.isDirectory())
          return { head: String(stat.dev), tree: String(stat.ino) };
      },
      accountStamp: (run) =>
        JSON.stringify(
          [
            ...new Set(
              run.provider === "factory"
                ? run.factory.workers.map((w) => w.provider)
                : [run.provider],
            ),
          ].map((p) => [p, withAccount(home, p, accountId)]),
        ),
      processAlive: (pid) => {
        try {
          process.kill(pid, 0);

          return true;
        } catch (error) {
          return !(
            error instanceof Error &&
            "code" in error &&
            error.code === "ESRCH"
          );
        }
      },
      available,
      invoke: (
        run,
        worker,
        instruction,
        signal,
        progress,
        target,
        _paths,
        threads,
        control,
      ) => {
        if (run.inPlace) checkFolder(run.cwd);

        const files = invocationFiles(run);

        return withAccount(
          home,
          run.provider === "factory" ? worker.provider : run.provider,
          () =>
            agentStarted.run(control?.started, () =>
              invoke(
                run,
                worker,
                instruction,
                signal,
                recordTools(home, run, progress),
                target,
                storage.verify(files),
                threads,
                control,
              ),
            ),
        );
      },
      changes,
      rewindFiles: (run, project, index, runs, apply) =>
        rewindFiles(home, run, project, index, runs, apply),
      summaryOptions: (run, worker, details) => {
        const { provider, model } = run.provider === "factory" ? worker : run;

        return {
          budget: historyBudget(
            run.entries.at(-1)!,
            "",
            Number(process.env.FACTORY_CODE_CONTEXT_HANDOFF_TOKEN_CAP ?? 16000),
            modelWindow(provider, model, run.usage),
          ),
          details:
            process.env.FACTORY_CODE_TOOL_DETAILS !== "0" &&
            (run.paired
              ? process.env.FACTORY_CODE_RUNNER_HANDOFF_DETAILS === "1"
              : details),
        };
      },
      hookSnapshot: (run) => {
        const before = snapshot(home, run);

        return () =>
          names(
            repository(home, run).call,
            before.tree,
            snapshot(home, run).tree,
          );
      },
      snapshot: (run) => snapshot(home, run),
    },
    github,
    runner: runnerClient(tokens, storage),
  };
}

export function engineLayer(
  home: string,
  tokens: ReadonlyMap<string, string> = new Map(),
  invoke: Agent = agent,
  demo?: Dependencies["workers"]["demo"],
) {
  const adapters = localAdapters(home, tokens, invoke);

  const storage = Layer.effect(
    Storage,
    Effect.acquireRelease(
      Effect.sync(() => {
        const store = openStore(home, installed());

        // Refresh saved checkouts too, including projects added before runner support.
        for (const p of store.state().projects) {
          if (p.example || p.folder) continue;

          try {
            const latest = inspect(p.id, p.path);

            if (
              latest.revision !== p.factoryRevision ||
              latest.branch !== p.branch ||
              latest.factoryProblem !== p.factoryProblem
            )
              store.put(latest);
          } catch {
            // An offline volume must not prevent other projects from opening.
          }
        }

        for (const run of store.state().runs) {
          const pending = savedClarification(home, run);

          if (pending) store.save(waitForAnswers(run, pending));
        }

        return store;
      }),
      (store) => Effect.sync(() => store.close()),
    ),
  );

  return Engine.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        storage,
        Layer.succeed(Projects, adapters.files),
        Layer.succeed(
          Workers,
          demo ? { ...adapters.workers, demo } : adapters.workers,
        ),
        Layer.succeed(GitHub, adapters.github),
        Layer.succeed(Runner, adapters.runner),
      ),
    ),
  );
}
