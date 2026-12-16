import { canRestartSession } from "../../../shared/sessions.ts";
import {
  Action,
  workspaces,
  scratchId,
  type Run,
} from "../../../shared/contracts.ts";
import {
  DailyChange,
  defaults,
  sparseFolders,
  type Daily,
  type Automation,
} from "../../../shared/daily.ts";
import { checkChoice } from "../../../shared/models.ts";
import type { Store, ProjectFiles } from "../../ports.ts";
import { explain } from "../../domain/errors.ts";
import { append, entry } from "./events.ts";

const busy = (run: Run) => run.status === "running" || run.status === "waiting";

export function dailyService(
  store: Store,
  files: ProjectFiles,
  act: (action: Action) => string,
  publishing: Set<string>,
) {
  const read = () => store.state().daily ?? defaults;

  const save = (patch: Partial<Daily>) =>
    store.setDaily({ ...read(), ...patch, revision: read().revision + 1 });

  function put(job: Automation, receipt?: string) {
    const patch: Partial<Daily> = receipt ? { inboxReceipt: receipt } : {};
    save({
      ...patch,
      jobs: [job, ...read().jobs.filter((j) => j.id !== job.id)],
    });
  }

  function continuation(
    task: Pick<Automation, "thread" | "project" | "provider">,
  ) {
    if (!task.thread) return;
    const run = store.get(task.thread);

    if (
      !store.state().models.nativeSessions ||
      !canRestartSession(run) ||
      !run.nativeSession ||
      run.remote ||
      run.paired ||
      run.project !== task.project ||
      run.provider !== task.provider ||
      run.goal ||
      run.queue?.items.length ||
      (run.permission && run.permission !== "standard") ||
      publishing.has(run.id)
    )
      throw Error(
        "Choose an idle local session with standard permissions, no goal or queue and the same provider.",
      );

    return run;
  }

  function execute(
    job: Automation,
    now: number,
    scheduled: boolean,
    receipt?: string,
  ) {
    const { projects, runs } = store.state();

    const project = (job.thread ? workspaces(store.state()) : projects).find(
      (p) => p.id === job.project,
    );

    // Older settings only have history. Keep active work independent of its display limit.
    const activeRun =
      job.activeRun ?? job.history.find((h) => h.run)?.run ?? "";

    const history = [
      { at: now, run: "", error: "Interrupted during dispatch" },
      ...job.history,
    ].slice(0, 30);

    const next = scheduled
      ? {
          ...job,
          enabled: job.minutes > 0,
          next: job.minutes
            ? job.next +
              (1 + Math.floor((now - job.next) / (job.minutes * 60000))) *
                job.minutes *
                60000
            : job.next,
          history,
        }
      : { ...job, history };

    // Claim the occurrence before starting a process. Do not replay an uncertain launch after a crash.
    put(next, receipt);

    let run = "",
      error = "";

    try {
      if (
        !project ||
        (project.folder && !job.thread) ||
        project.revision !== job.revision
      )
        throw Error(
          "Project settings changed. Edit and save the automation again.",
        );

      if (runs.some((r) => r.id === activeRun && busy(r)))
        throw Error("Skipped because the previous run is still active.");
      const prior = continuation(job);
      run = act(
        Action.cases.Start.make({
          project: project.id,
          revision: job.revision,
          from: prior?.id ?? "",
          workspaceVersion: prior?.workspaceVersion ?? "",
          direct: job.provider !== "factory",
          provider: job.provider,
          model: prior?.model ?? job.model,
          prompt: job.prompt,
          permission: "standard",
        }),
      );
    } catch (e) {
      error = explain(e).slice(0, 500);
    }

    put({
      ...next,
      activeRun: run || activeRun,
      history: [{ at: now, run, error }, ...history.slice(1)],
    });

    return run;
  }

  function manage(
    { change: c, revision }: Extract<Action, { _tag: "Daily" }>,
    hasSession: (id: string) => boolean,
  ) {
    const config = read();

    if (revision !== config.revision)
      throw Error("Settings changed. Review them before saving.");
    const { projects, providers, runs } = store.state();

    if (DailyChange.guards.Collection(c)) {
      const name = c.name.trim();

      const rest = (config.collections ?? []).filter(
        (row) => row.name !== name,
      );

      const members = [...new Set(c.projects)];

      if (
        !name ||
        name.length > 60 ||
        members.some((id) => !projects.some((p) => p.id === id)) ||
        (members.length && rest.length >= 100)
      )
        throw Error(
          "Choose existing projects and a workspace name up to 60 characters.",
        );
      save({
        collections: members.length
          ? [{ name, projects: members }, ...rest]
          : rest,
      });
    } else if (DailyChange.guards.Browser(c)) {
      const run = store.get(c.id);

      const key = JSON.stringify([
        run.project,
        run.remote?.environment ?? "local",
      ]);

      save({ browser: { ...config.browser, [key]: c.policy } });
    } else if (DailyChange.guards.Access(c)) {
      if (!store.state().environments.some((e) => e.id === c.environment))
        throw Error("Unknown environment.");

      if (runs.some((r) => r.remote?.environment === c.environment && busy(r)))
        throw Error(
          "Finish active remote tasks before changing the access policy.",
        );
      save({ access: { ...config.access, [c.environment]: c.mode } });
    } else if (DailyChange.guards.Preferences(c)) {
      const {
        scratchDays,
        compactMinutes,
        idleMinutes,
        context,
        nativeCompact,
      } = c;

      if (
        scratchDays < 0 ||
        scratchDays > 3650 ||
        compactMinutes < 0 ||
        compactMinutes > 525600 ||
        idleMinutes < 1 ||
        idleMinutes > 1440
      )
        throw Error("Check cleanup days and idle time limits.");
      save({
        scratchDays,
        compactMinutes,
        idleMinutes,
        context,
        nativeCompact,
      });
    } else if (DailyChange.guards.Workspace(c)) {
      const p = projects.find((p) => p.id === c.project);

      if (!p || p.folder) throw Error("Choose a Git project.");
      sparseFolders(c.options.sparse);

      if (c.options.previewWait < 0 || c.options.previewWait > 120)
        throw Error("Choose a readiness timeout from 0 to 120 seconds.");
      save({ projects: { ...config.projects, [p.id]: c.options } });
    } else if (DailyChange.guards.Clean(c)) {
      const run = store.get(c.id);

      if (
        run.updated !== c.version ||
        !run.archived ||
        busy(run) ||
        publishing.has(c.id) ||
        hasSession(c.id) ||
        runs.some((r) => r.id !== c.id && r.cwd === run.cwd)
      )
        throw Error(
          "Close shells and select an unshared, idle archived worktree.",
        );
      files.cleanWorktree(run);
      store.save(
        append(
          run,
          entry("", "log", "Worktree removed. Git branch retained."),
          { missing: true },
        ),
      );
    } else if (DailyChange.guards.Schedule(c)) {
      const p = (c.thread ? workspaces(store.state()) : projects).find(
        (p) => p.id === c.project,
      );

      const prior = config.jobs.find((j) => j.id === c.id);

      if (
        !p ||
        (p.folder && !c.thread) ||
        (!prior && c.id) ||
        (!prior && config.jobs.length >= 100) ||
        !c.name.trim() ||
        !c.prompt.trim() ||
        c.next <= Date.now() ||
        !Number.isFinite(new Date(c.next).getTime()) ||
        c.minutes < 0 ||
        c.minutes > 525600 ||
        (c.provider !== "factory" && !providers.includes(c.provider)) ||
        (c.provider === "factory" && !p.factory)
      )
        throw Error(
          "Choose a future time, available workflow and Git project. Enter a name, task and valid repeat interval.",
        );
      checkChoice(c);
      continuation(c);
      put({
        id: prior?.id ?? crypto.randomUUID(),
        enabled: true,
        project: p.id,
        thread: c.thread ?? "",
        revision: p.revision,
        name: c.name.trim(),
        prompt: c.prompt,
        provider: c.provider,
        model: c.model,
        next: c.next,
        minutes: c.minutes,
        activeRun:
          prior?.activeRun ?? prior?.history.find((h) => h.run)?.run ?? "",
        history: prior?.history ?? [],
      });
    } else {
      const job = config.jobs.find((j) => j.id === c.id);

      if (!job) throw Error("Automation missing.");

      if (c.op === "remove")
        save({ jobs: config.jobs.filter((j) => j.id !== c.id) });
      else if (c.op === "run") return execute(job, Date.now(), false);
      else if (c.op === "resume" && job.next <= Date.now())
        throw Error("Edit and save a future start time first.");
      else put({ ...job, enabled: c.op === "resume" });
    }

    return "";
  }

  function tick(hasShell: (id: string) => boolean, now = Date.now()) {
    const settings = read();

    for (const job of settings.jobs)
      if (job.enabled && job.next <= now) execute(job, now, true);

    if (!settings.scratchDays && !settings.compactMinutes) return;

    for (const run of store.state().runs) {
      if (
        busy(run) ||
        run.sideChat ||
        run.remote ||
        run.cloud ||
        publishing.has(run.id) ||
        hasShell(run.id) ||
        run.queue?.items.length ||
        run.pendingMerge ||
        run.goal
      )
        continue;
      const age = now - run.updated;

      if (
        settings.scratchDays &&
        run.project === scratchId &&
        run.archived &&
        run.folder &&
        now - (run.archivedAt || run.updated) >=
          settings.scratchDays * 86400000 &&
        !store.state().runs.some((r) => r.id !== run.id && r.cwd === run.cwd)
      ) {
        act(
          Action.cases.DeleteScratch.make({
            id: run.id,
            version: run.updated,
            archive: run.sidebarVersion ?? "",
          }),
        );
      }

      if (
        !settings.compactMinutes ||
        age < settings.compactMinutes * 60000 ||
        run.archived ||
        run.status !== "completed" ||
        run.design ||
        run.missing ||
        !["codex", "claude-code"].includes(run.provider)
      )
        continue;

      const last = run.entries.findLast(
        (e) => e.kind === "request" || e.newSession || e.compaction,
      );

      if (!last || last.kind !== "request" || last.compactRequest) continue;

      try {
        act(
          Action.cases.Start.make({
            project: run.project,
            from: run.id,
            provider: run.provider,
            model: run.model,
            prompt: "/compact",
            revision: "",
            workspaceVersion: run.workspaceVersion ?? "",
          }),
        );

        return;
      } catch {
        /* A shared workspace may still be busy. */
      }
    }
  }

  // Only the FIFO head is ever delivered. Claim it with the history row
  // before dispatch, so a lost acknowledgement cannot start another agent.
  function deliver(id: string, receipt: string) {
    const settings = read();

    if (settings.inboxReceipt === receipt) return true;
    const job = settings.jobs.find((item) => item.id === id);

    if (!job || !job.enabled) return false;
    const active = job.activeRun ?? job.history.find((h) => h.run)?.run;

    if (
      active &&
      store
        .state()
        .runs.some(
          (r) => r.id === active && (busy(r) || r.status === "interrupted"),
        )
    )
      return false;
    const state = store.state();

    const project = (job.thread ? workspaces(state) : state.projects).find(
      (p) => p.id === job.project,
    );

    if (
      !project ||
      project.revision !== job.revision ||
      (project.folder && !job.thread)
    )
      return false;

    try {
      continuation(job);
    } catch {
      return false;
    }

    execute(job, Date.now(), false, receipt);

    return true;
  }

  return { manage, tick, deliver };
}
