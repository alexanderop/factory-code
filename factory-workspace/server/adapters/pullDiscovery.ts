import { Effect } from "effect";
import { localThread } from "../../shared/linkedPulls.ts";
import { PullAction, PullReply } from "../../shared/pulls.ts";
import { reconcilePulls } from "../features/runs/linkedPulls.ts";
import type { Store } from "../ports.ts";
import { githubRequest } from "./github.ts";
import { pullRequest } from "./pulls.ts";
import { git } from "./workspace.ts";

// One page per repository per pass. Only look up repositories where Git
// already knows about a published branch for an unsettled local thread.
export function pullDiscovery(store: Store, api = githubRequest) {
  const pages = new Map<string, number>();

  return Effect.gen(function* () {
    const { projects, runs } = store.state();
    const seen = new Set<string>();

    for (const project of projects) {
      const repo = project.githubRepo;

      if (!repo || seen.has(repo.toLowerCase())) continue;

      const candidates = runs.filter(
        (r) =>
          r.project === project.id &&
          localThread(r) &&
          !r.organization?.settled,
      );

      if (!candidates.length) continue;
      const page = pages.get(repo) ?? 1;

      const reply = yield* Effect.tryPromise(async () => {
        const branches = new Set(
          git(
            project.path,
            "for-each-ref",
            "--format=%(refname)",
            "refs/remotes/origin/factory-code",
          ).split("\n"),
        );

        if (
          !candidates.some((r) =>
            branches.has("refs/remotes/origin/" + r.branch),
          )
        )
          return;
        seen.add(repo.toLowerCase());

        return pullRequest(
          store.state(),
          {
            project: project.id,
            repo,
            action: PullAction.cases.List.make({
              page,
              filter: "open",
              sort: "updated",
            }),
          },
          api,
        );
      }).pipe(Effect.catch(() => Effect.succeed(undefined)));

      if (!reply || !PullReply.guards.List(reply)) continue;
      pages.set(repo, reply.more && page < 1000 ? page + 1 : 1);
      reconcilePulls(store, reply);
    }
  });
}
