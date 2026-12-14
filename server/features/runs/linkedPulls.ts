import type { Run } from "../../../shared/contracts.ts";
import {
  linkedPulls,
  localThread,
  pullKey,
  validPull,
} from "../../../shared/linkedPulls.ts";
import {
  PullReply,
  type PullRef,
  type PullSummary,
} from "../../../shared/pulls.ts";
import type { Store } from "../../ports.ts";

export function linkPull(run: Run, pull: PullRef, link: boolean): Run {
  if (!localThread(run)) throw Error("Choose an unarchived local thread.");

  if (!validPull(pull)) throw Error("Choose a valid GitHub pull request.");
  const key = pullKey(pull);
  const items = linkedPulls(run);
  const old = items.find((item) => pullKey(item) === key);
  const remaining = items.filter((item) => pullKey(item) !== key);
  const dismissed = new Set(run.pullLinks?.dismissed);

  if (link) {
    dismissed.delete(key);
    remaining.unshift(old ?? { repo: pull.repo, number: pull.number });
  } else {
    if (!old) return run;
    dismissed.add(key);
  }

  return {
    ...run,
    pullLinks: { items: remaining, dismissed: Array.from(dismissed) },
  };
}

// Reconcile only positive observations. A filtered page cannot prove that
// a missing PR closed. Never alter approval versions or checkout metadata.
export function reconcilePulls(
  store: Pick<Store, "state" | "save">,
  reply: PullReply,
) {
  const rows: readonly PullSummary[] = PullReply.guards.Detail(reply)
    ? [reply.item]
    : PullReply.guards.List(reply)
      ? reply.items
      : [];

  if (!rows.length) return;
  const { projects, runs } = store.state();

  const origins = new Map(
    projects.map((p) => [p.id, p.githubRepo?.toLowerCase()]),
  );

  const repo = reply.repo;

  for (const run of runs) {
    if (!localThread(run)) continue;
    const origin = origins.get(run.project);
    const dismissed = run.pullLinks?.dismissed ?? [];
    const items = [...linkedPulls(run)];
    let changed = false;

    for (const row of rows) {
      const item = {
        repo,
        number: row.number,
        title: row.title,
        state: row.state,
      };

      const key = pullKey(item);

      if (!validPull(item) || dismissed.includes(key)) continue;
      const index = items.findIndex((p) => pullKey(p) === key);
      const old = items[index];

      if (old) {
        if (old.state === item.state && old.title === item.title) continue;
        items[index] = item;
      } else {
        if (
          !origin ||
          run.organization?.settled ||
          row.state !== "open" ||
          row.branch !== run.branch ||
          row.sourceRepo.toLowerCase() !== origin
        )
          continue;
        items.push(item);
      }

      changed = true;
    }

    if (changed) store.save({ ...run, pullLinks: { items, dismissed } });
  }
}
