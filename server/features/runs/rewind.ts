import { branchSession } from "./sessionBranch.ts";
import { Action, emptyQueue, type Run } from "../../../shared/contracts.ts";
import { workspaceStamp } from "../../../shared/relocation.ts";
import { editableTurn, type RewindPlan } from "../../../shared/rewind.ts";
import { watching } from "../../../shared/watches.ts";
import { resumeThread } from "../../domain/triage.ts";
import type { Store, ProjectFiles, Execution } from "../../ports.ts";

function truncate(run: Run, plan: RewindPlan, diff: string): Run {
  const { index, prompt, attachments } = plan;
  const prior = run.entries[index - 1];

  const cut =
    prior?.kind === "log" &&
    !prior.compaction &&
    prior.text.startsWith("Switched to ")
      ? index - 1
      : index;

  const merged = run.entries[index].merged;

  const base =
    run.origin?.reply != null && run.origin.reply >= cut
      ? { ...run, origin: { ...run.origin, reply: null } }
      : run;

  const workspaceVersion = crypto.randomUUID();
  const entries = run.entries.slice(0, cut);

  return {
    ...resumeThread(base),
    pendingMerge: merged ? { ...merged, token: crypto.randomUUID() } : null,
    goal: null,
    nativeSession: branchSession(run, { ...run, workspaceVersion }, entries),
    rewindReceipt: run.paired ? plan.token : "",
    rewindDraft: { prompt, attachments },
    entries,
    checkpoints: run.checkpoints?.filter((p) => p.index < cut) ?? [],
    questions: run.questions?.filter((q) => q.index < cut) ?? [],
    // Keep billed totals but detach removed requests from reused event positions.
    usage:
      run.usage?.map((row) =>
        row.request >= cut ? { ...row, request: -1 } : row,
      ) ?? [],
    queue: { ...emptyQueue, revision: (run.queue?.revision ?? 0) + 1 },
    stage: "",
    status: "ready",
    diff,
    updated: Math.max(Date.now(), run.updated + 1),
    workspaceVersion,
  };
}

export function rewinds(
  store: Store,
  files: ProjectFiles,
  workers: Execution,
  publishing: ReadonlySet<string>,
) {
  const reviews = new Map<
    string,
    { plan: RewindPlan; stamp: string; revision: string; expires: number }
  >();

  return (
    action: Extract<Action, { _tag: "CheckRewind" | "Rewind" }>,
    hasSession: (id: string) => boolean,
  ) => {
    const { id } = action;
    const run = store.get(id);
    const { projects, runs } = store.state();
    const project = projects.find((p) => p.id === run.project);
    const review = reviews.get(id);
    const checking = Action.guards.CheckRewind(action);
    const index = checking ? action.index : (review?.plan.index ?? -1);

    if (
      !editableTurn(run, index) ||
      publishing.has(id) ||
      (checking && action.version !== run.updated)
    )
      throw Error(
        "Choose a message in an idle local thread and review it again.",
      );

    if (run.pendingMerge || run.queue?.items.length || watching(run).length)
      throw Error(
        "Resolve pending merges, clear queued turns and stop PR watches before rewinding.",
      );
    const request = run.entries[index];
    files.verifyUploads(request.attachments ?? []);

    function restore(apply?: { revision: string; save: () => void }) {
      if (!workers.rewindFiles || !project || run.inPlace || run.folder)
        throw Error("File restore requires a managed Git worktree.");

      if (hasSession(run.id))
        throw Error("Close running terminals and project actions first.");

      return workers.rewindFiles(run, project, index, runs, apply);
    }

    const stamp = workspaceStamp(run);

    if (checking) {
      let preview;
      let problem = "";

      try {
        preview = restore();
      } catch (error) {
        problem =
          error instanceof Error
            ? error.message.slice(0, 400)
            : "Cannot safely restore this worktree.";
      }

      const plan: RewindPlan = {
        token: crypto.randomUUID(),
        id,
        index,
        prompt: request.text,
        attachments: request.attachments ?? [],
        turns: run.entries.slice(index).filter((e) => e.kind === "request")
          .length,
        count: preview?.count ?? 0,
        paths: preview?.paths ?? [],
        problem,
      };

      for (const [key, item] of reviews)
        if (item.expires <= Date.now() || reviews.size >= 100)
          reviews.delete(key);
      reviews.set(id, {
        plan,
        stamp,
        revision: preview?.revision ?? "",
        expires: Date.now() + 300000,
      });

      return { id, rewindPlan: plan };
    }

    if (
      !review ||
      review.plan.token !== action.token ||
      review.expires <= Date.now() ||
      review.stamp !== stamp
    )
      throw Error(
        "Thread changed or review expired. Review the message again.",
      );
    reviews.delete(id);

    const save = () => {
      let diff = run.diff;

      try {
        diff = workers.changes(run);
      } catch {
        if (action.files) throw Error("Cannot verify the restored worktree.");
      }

      store.rewind(run, truncate(run, review.plan, diff));
    };

    if (action.files) {
      if (review.plan.problem) throw Error(review.plan.problem);
      restore({ revision: review.revision, save });
    } else save();

    return { id, rewindPlan: review.plan };
  };
}
