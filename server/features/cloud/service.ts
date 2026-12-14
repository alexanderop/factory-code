import { joinGroup } from "../../domain/groups.ts";
import { Action, permitted } from "../../../shared/contracts.ts";

import { Effect, type Scope } from "effect";
import type { CloudPlan, CloudRun, Run } from "../../../shared/contracts.ts";
import {
  applyGo,
  inspectCloud,
  cloudStatus,
  createIssue,
  dispatchWorkflow,
} from "./workflow.ts";
import type { Store, Inspect, GitHubApi } from "../../ports.ts";
import { explain } from "../../domain/errors.ts";

export type CloudAction = Extract<
  Action,
  { _tag: "CheckCloud" | "StartCloud" | "RefreshCloud" }
>;

type Checked = Awaited<ReturnType<typeof inspectCloud>>;

type Approval = {
  draftGroup: string;
  project: string;
  prompt: string;
  checked: Checked;
  expires: number;
};

export function cloudRunner(
  store: Pick<Store, "state" | "get" | "save">,
  scope: Scope.Scope,
  api: GitHubApi,
  inspect: Inspect,
) {
  const approvals = new Map<string, Approval>();
  const pending = new Set<string>();
  const refreshing = new Set<string>();
  const watching = new Set<string>();

  const target = (project: string, repo: string) => {
    const saved = store.state().projects.find((p) => p.id === project);

    if (!saved) throw Error("Choose a project.");
    const p = inspect(saved.id, saved.path);

    if (
      !p.factory ||
      !permitted(p.factory, "github") ||
      !p.actionsRepo ||
      p.actionsRepo !== repo
    )
      throw Error("The GitHub target changed. Refresh the project.");

    return p;
  };

  function update(id: string, cloud: CloudRun) {
    const run = store.get(id);

    const status: Run["status"] = (
      {
        Submitting: "running",
        Requested: "running",
        Running: "running",
        Completed: "completed",
        "Ready for review": "completed",
        Blocked: "failed",
        Failed: "failed",
        Cancelled: "cancelled",
        Unconfirmed: "interrupted",
      } as const
    )[cloud.phase];

    if (
      JSON.stringify(run.cloud) === JSON.stringify(cloud) &&
      run.status === status
    )
      return;
    store.save({ ...run, cloud, status, updated: Date.now() });
  }

  async function refresh(id: string) {
    const { cloud, created } = store.get(id);

    if (
      !cloud ||
      (!cloud.issue && !cloud.runId) ||
      cloud.phase === "Submitting"
    )
      throw Error("No submitted issue to refresh.");

    if (refreshing.has(id)) return;
    refreshing.add(id);

    try {
      const result = await cloudStatus(api, cloud);

      if (!result.runId && Date.now() - created > 600000)
        update(id, {
          ...result,
          phase: "Unconfirmed",
          summary:
            "No linked run found. Check the issue and the workflow on GitHub.",
        });
      else update(id, result);
    } finally {
      refreshing.delete(id);
    }
  }

  function watch(id: string) {
    if (watching.has(id)) return;
    watching.add(id);

    const work = Effect.gen(function* () {
      while (store.get(id).status === "running") {
        yield* Effect.sleep("25 seconds");
        const run = store.get(id);

        if (run.status !== "running" || !run.cloud) break;

        if (Date.now() - run.created > 6 * 3600000) {
          update(id, {
            ...run.cloud,
            phase: "Unconfirmed",
            summary: "Automatic checks paused. Refresh from GitHub.",
          });
          break;
        }

        yield* Effect.tryPromise(() => refresh(id)).pipe(
          Effect.catch(() => Effect.void),
        );
      }
    }).pipe(Effect.ensuring(Effect.sync(() => watching.delete(id))));

    Effect.runSync(Effect.forkIn(work, scope));
  }

  function resume(run: Run) {
    if (!run.cloud) return;

    if (run.cloud.phase === "Submitting") {
      update(run.id, {
        ...run.cloud,
        phase: "Unconfirmed",
        summary: "Submission was interrupted. Check GitHub before retrying.",
      });
    } else watch(run.id);
  }

  async function handle(
    action: CloudAction,
  ): Promise<{ id: string; plan?: CloudPlan }> {
    if (Action.guards.RefreshCloud(action)) {
      await refresh(action.id);

      if (store.get(action.id).status === "running") watch(action.id);

      return { id: action.id };
    }

    if (Action.guards.CheckCloud(action)) {
      const { repo, project } = action;
      const prompt = action.prompt.trim();

      const checked = await inspectCloud(
        api,
        repo,
        prompt,
        target(project, repo).factory?.dispatch,
      );

      for (const [key, value] of approvals)
        if (value.expires < Date.now()) approvals.delete(key);
      const token = crypto.randomUUID();
      approvals.set(token, {
        draftGroup: action.draftGroup ?? "",
        project,
        prompt,
        checked,
        expires: Date.now() + 300000,
      });
      const { branch, visibility, login, issue, title, body } = checked;

      const plan: CloudPlan = {
        token,
        branch,
        visibility,
        repo,
        login,
        issue,
        title,
        body,
      };

      return {
        id: project,
        plan:
          "dispatch" in checked && checked.dispatch
            ? { ...plan, dispatch: checked.dispatch }
            : plan,
      };
    }

    const approval = approvals.get(action.token);
    approvals.delete(action.token);

    if (!approval || approval.expires < Date.now())
      throw Error("Confirmation expired. Review your request again.");
    const { project, prompt, checked } = approval;
    const { repo, title, body, previous } = checked;
    const key = repo + "#" + (checked.issue || prompt);

    if (pending.has(key)) throw Error("Already submitting this request.");
    pending.add(key);

    try {
      const current = await inspectCloud(
        api,
        repo,
        prompt,
        target(project, repo).factory?.dispatch,
      );

      if (JSON.stringify(current) !== JSON.stringify(checked))
        throw Error("The GitHub target or issue changed. Review it again.");
      const p = target(project, repo);
      const dispatch = p.factory?.dispatch;

      if (
        JSON.stringify(dispatch) !==
        JSON.stringify("dispatch" in current ? current.dispatch : undefined)
      )
        throw Error("The workflow changed. Review it again.");

      const id = crypto.randomUUID(),
        now = Date.now();

      let cloud: CloudRun = {
        repo,
        issue: checked.issue,
        previous,
        runId: "",
        pr: "",
        summary: "",
        phase: "Submitting",
      };

      if (dispatch) cloud = { ...cloud, dispatch };

      // Persist the intent before either network write. Restart never retries a write.
      const join = joinGroup(store.state().runs, approval.draftGroup, now);
      store.save(
        join({
          id,
          project,
          cloud,
          title,
          provider: "factory",
          model: "",
          branch: checked.branch,
          base: "",
          cwd: "",
          stage: "",
          status: "running",
          created: now,
          updated: now,
          archived: false,
          diff: "",
          factory: p.factory!,
          entries: [
            {
              stage: "",
              kind: "request",
              text: checked.issue ? "#" + checked.issue + " · " + title : body,
              time: now,
              duration: 0,
            },
          ],
        }),
      );

      try {
        if (dispatch) {
          const runId = await dispatchWorkflow(
            api,
            repo,
            dispatch,
            checked.branch,
            prompt,
          );

          update(id, {
            ...cloud,
            runId,
            phase: "Requested",
            summary: "GitHub accepted the workflow request.",
          });
          watch(id);

          return { id };
        }

        if (!cloud.issue) {
          cloud = {
            ...cloud,
            issue: await createIssue(api, repo, title, body),
          };
          update(id, cloud);
        }

        await applyGo(api, repo, cloud.issue);
        update(id, {
          ...cloud,
          phase: "Requested",
          summary: "Label applied. Waiting for GitHub Actions to report a run.",
        });
        watch(id);
      } catch (error) {
        update(id, {
          ...cloud,
          phase: "Unconfirmed",
          summary:
            (dispatch
              ? "Could not confirm dispatch. Check GitHub before retrying. "
              : cloud.issue
                ? "Could not confirm the trigger. Check the issue before retrying. "
                : "Could not confirm issue creation. Check GitHub before retrying. ") +
            explain(error),
        });
      }

      return { id };
    } finally {
      pending.delete(key);
    }
  }

  return { handle, resume };
}
