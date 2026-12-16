import { Schema as S } from "effect";
import {
  linkedPulls,
  localThread,
  pullKey,
  validPull,
} from "../../../shared/linkedPulls.ts";
import { canSettle, onTimer, settle } from "../../domain/triage.ts";
import type { GitHubApi, Store } from "../../ports.ts";

const decode = S.decodeUnknownSync(
  S.Struct({
    number: S.Int,
    title: S.String,
    state: S.Literals(["open", "closed"]),
    closed_at: S.NullOr(S.String),
    merged_at: S.NullOr(S.String),
    base: S.Struct({ repo: S.Struct({ full_name: S.String }) }),
  }),
);

type Busy = (id: string) => boolean;

const idle = () => false;

export function timers(store: Store, busy: Busy = idle, now = Date.now()) {
  const { runs, threadSettings } = store.state();

  for (const run of runs) {
    const next = onTimer(run, threadSettings, now, busy(run.id));

    if (next !== run) store.save(next);
  }
}

// Never infer closure from a missing row or a partial list. Bound work per
// sweep and share a read when multiple threads reference the same PR.
export function settlement(store: Store, api: GitHubApi, busy: Busy = idle) {
  let offset = 0;

  return async function checkPulls() {
    const candidates = store
      .state()
      .runs.filter(
        (r) =>
          localThread(r) &&
          canSettle(r) &&
          !busy(r.id) &&
          linkedPulls(r).length,
      );

    const reads = new Map<string, ReturnType<typeof decode> | null>();

    if (!candidates.length) return;
    offset %= candidates.length;

    for (const candidate of [
      ...candidates.slice(offset),
      ...candidates.slice(0, offset),
    ]) {
      if (reads.size >= 30) break;
      offset++;
      const { id } = candidate;

      for (const p of linkedPulls(candidate)) {
        const key = pullKey(p);

        if (!validPull(p) || reads.has(key)) continue;

        if (reads.size >= 30) break;
        reads.set(key, null);

        try {
          const row = decode(
            await api("repos/" + p.repo + "/pulls/" + p.number),
          );

          if (
            row.number === p.number &&
            row.base.repo.full_name.toLowerCase() === p.repo.toLowerCase()
          )
            reads.set(key, row);
        } catch {
          /* Leave unreadable links open for the next sweep. */
        }
      }

      // A watch, user message, unlink or project removal may have happened
      // while a request was in flight. Decide solely from current state.
      const { runs, threadSettings } = store.state();
      const run = runs.find((r) => r.id === id);

      if (!run || !localThread(run) || !canSettle(run) || busy(id)) continue;
      const links = linkedPulls(run);
      let changed = false;
      let complete = links.length > 0;
      let latest = 0;
      let reason: "closed" | "merged" = "closed";

      const items = links.map((p) => {
        const row = reads.get(pullKey(p));

        if (!row) {
          complete = false;

          return p;
        }

        const state =
          row.state === "open" ? "open" : row.merged_at ? "merged" : "closed";

        const at = Date.parse(row.merged_at ?? row.closed_at ?? "");

        if (state === "open" || !Number.isFinite(at)) complete = false;
        else if (at > latest) {
          latest = at;
          reason = state;
        }

        if (p.state === state && p.title === row.title) return p;
        changed = true;

        return { ...p, state, title: row.title } as const;
      });

      const next = changed
        ? {
            ...run,
            pullLinks: { items, dismissed: run.pullLinks?.dismissed ?? [] },
          }
        : run;

      const anchor = Math.max(
        run.created,
        run.triage?.resumed ?? 0,
        run.entries.findLast((e) => e.kind === "request" && !e.watchTurn)
          ?.time ?? 0,
      );

      if (
        complete &&
        latest >= anchor &&
        (threadSettings.onMerge || reason === "closed")
      )
        store.save(settle(next, reason));
      else if (changed) store.save(next);
    }
  };
}
