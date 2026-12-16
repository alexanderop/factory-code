import { createHash } from "node:crypto";
import { factoryQuestion } from "../../../shared/questions.ts";
import { retryTarget } from "../../../shared/factoryRun.ts";
import { dailyService } from "./daily.ts";
import { sessionTransfers } from "./sessionTransfers.ts";
import { pauseGoal, changeGoal, checkObjective } from "./goals.ts";
import {
  canRestartSession,
  clearCommand,
  sessionCommand,
} from "../../../shared/sessions.ts";
import { rewinds } from "./rewind.ts";
import { projectActions } from "./projectActions.ts";
import { defaultPermission } from "../../../shared/permissions.ts";
import { sideChats } from "./sideChats.ts";
import { occupant, sameWorkspace } from "../../../shared/forks.ts";
import { branchThread, mergeBack } from "./forks.ts";
import {
  defaultProfile,
  projectImpact,
} from "../../../shared/projectManagement.ts";
import { relocation } from "./relocation.ts";
import { markVisit } from "../../domain/attention.ts";
import { joinGroup } from "../../domain/groups.ts";
import { settingsIssue, awake } from "../../../shared/triage.ts";
import { sidebarService, isSidebar } from "./sidebar.ts";
import { settlement, timers } from "./settlement.ts";
import { forget, watchService } from "./watch.ts";
import { changeIssue, detectIssues } from "./linkedIssues.ts";
import { linkPull } from "./linkedPulls.ts";
import { pullThread } from "./pullThread.ts";
import { capture } from "./checkpoints.ts";
import { checkChoice, modelOptions } from "../../../shared/models.ts";
import { changeModels, startModels } from "./models.ts";
import { promptSummary } from "../../../shared/context.ts";
import { referencedRuns } from "./context.ts";
import { GitRequest, Publication } from "../../../shared/git.ts";
import { publish } from "./publication.ts";
import { Effect, type Scope } from "effect";
import {
  Action,
  runnerTrusted,
  localFactoryReady,
  scratchId,
  type Run,
  permitted,
} from "../../../shared/contracts.ts";
import {
  checkpoint,
  recover,
  checkpointProblem,
  checkpointResume,
} from "./recovery.ts";
import { execution } from "./execution.ts";
import { append, entry } from "./events.ts";
import {
  changeQueue,
  newSession,
  followUp,
  pauseQueue,
  requestEntry,
  requestText,
} from "./queue.ts";
import { checked } from "../../domain/cards.ts";
import {
  selectFactory,
  sourceRevision,
} from "../../../shared/factorySelection.ts";
import { chatFactory } from "../../domain/chatFactory.ts";
import type { Store, ProjectFiles, Execution, GitHubApi } from "../../ports.ts";
import type { cloudRunner } from "../cloud/service.ts";
import type { remoteRunner } from "../runner/service.ts";

const isCloudAction = Action.isAnyOf([
  "StartCloud",
  "CheckCloud",
  "RefreshCloud",
]);

const isRunnerAction = Action.isAnyOf([
  "ConnectRunner",
  "BindRunner",
  "DeleteRunner",
  "CheckRunner",
  "StartRunner",
  "RefreshRunner",
]);

const isRunControl = Action.isAnyOf(["Answer", "Stop"]);

export function runService(
  store: Store,
  scope: Scope.Scope,
  files: ProjectFiles,
  workers: Execution,
  cloud: ReturnType<typeof cloudRunner>,
  remote: ReturnType<typeof remoteRunner>,
  github: GitHubApi,
) {
  const publishing = new Set<string>();
  const daily = dailyService(store, files, act, publishing);
  const sessions = sessionTransfers(store, files, remote);

  const rewind = rewinds(store, files, workers, publishing);
  const actions = projectActions(store, publishing);

  const { launch, interrupt, streams, steering, questions, permissions } =
    execution(store, scope, workers, publishing, remote.channels);

  const sidebar = sidebarService(store, Date.now, interrupt);
  const side = sideChats(store, files, workers, launch);
  const relocate = relocation(store, files, workers, publishing);
  const watches = watchService(store, github, launch, publishing);

  const { inspect, createGlobal, writeInstructions, editFactory, effective } =
    files;

  function checkedRunner(run: Run) {
    const p = store.state().projects.find((item) => item.id === run.project);

    if (!p?.factory || !runnerTrusted(p) || !localFactoryReady(p))
      throw Error("Enable this project’s local factory runner before sending.");

    // Check before consuming a draft or pending answers. The adapter checks
    // again immediately before launching the process.
    const latest = inspect(p.id, p.path, p.example);

    if (latest.factory?.sketchcastRunner !== p.factory.sketchcastRunner) {
      store.put(latest);
      throw Error(
        "The project runner changed. Review the refreshed blueprint and send again.",
      );
    }

    return p.factory;
  }

  function act(
    action: Action,
    hosted?: { id: string; options: Run["paired"] },
    comparison?: Run["comparison"],
    base?: string,
    trial?: { id: string; factory: Run["factory"] },
  ): string {
    const { projects, runs, providers } = store.state();

    function project(id: string) {
      const p = projects.find((p) => p.id === id);

      if (!p) throw Error("Choose a project.");

      return p;
    }

    function saveDefaults(
      action: Extract<Action, { _tag: "CreateGlobal" | "SaveDefaults" }>,
    ) {
      const d = store.currentDefaults();

      if (action.revision !== d.revision) {
        store.reloadDefaults();
        throw Error(
          "Defaults changed. Copy your edits and reload before saving.",
        );
      }

      if (Action.guards.CreateGlobal(action)) {
        try {
          createGlobal(d);
        } finally {
          store.reloadDefaults();
        }

        return "";
      }

      if (
        (action.mode === "all" || action.mode === "fallback") &&
        (!d.factory || d.factory.warning)
      )
        throw Error(
          d.problem || d.factory?.warning || "Create a global factory first.",
        );

      if (action.enabled && (!action.text.trim() || d.textProblem))
        throw Error(
          d.textProblem ||
            "Enter instructions before enabling global CLAUDE.md.",
        );
      writeInstructions(d, action.text);
      store.reloadDefaults({
        mode: action.mode,
        enabled: action.enabled,
        factories: d.factories ?? {},
      });

      return "";
    }

    function useRemote(): never {
      throw Error("Use the remote handler.");
    }

    function useCloud(): never {
      throw Error("Use the asynchronous GitHub Actions handler.");
    }

    return Action.match(action, {
      Plan: ({ id, before, text }) => {
        const run = store.get(id);

        if (
          run.remote ||
          run.cloud ||
          run.archived ||
          (run.planText ?? "") !== before
        )
          throw Error("Review the current local plan.");
        store.save({ ...run, planText: text });

        return id;
      },
      TaskCheck: ({ id, index, time, item, checked }) => {
        const run = store.get(id);
        const row = run.entries[index];

        if (
          !row ||
          row.time !== time ||
          item < 0 ||
          item > 18000 ||
          run.archived ||
          run.remote ||
          run.cloud
        )
          throw Error("Choose a current local task.");
        store.save({
          ...run,
          taskChecks: {
            ...run.taskChecks,
            [index + "/" + time + "/" + item]: checked,
          },
        });

        return id;
      },
      Daily: useRemote,
      CheckRewind: () => {
        throw Error("Review through the rewind handler.");
      },
      Rewind: () => {
        throw Error("Confirm through the rewind handler.");
      },
      CheckFolder: relocate,
      MoveThread: relocate,
      MergeBack: (a) => mergeBack(store, a),
      DiscardMerge: (a) => mergeBack(store, a),
      TransferSession: useRemote,
      Delegate: side,
      SideChat: side,
      DeleteSide: (a) => {
        if (publishing.has(a.id))
          throw Error("Wait for publication to finish.");

        return side(a);
      },
      BranchThread: (a) => branchThread(store, workers, a),
      MarkRead: ({ targets, read }) => {
        const byId = new Map(runs.map((r) => [r.id, r]));
        const changes = new Map<string, Run>();

        for (const target of targets) {
          const current = byId.get(target.id);
          const next = current && markVisit(current, target, read);

          if (next) changes.set(next.id, next);
        }

        store.saveAll(Array.from(changes.values()));

        return "";
      },
      SetPermission: (action) => {
        if (publishing.has(action.id))
          throw Error("Wait for the workspace operation to finish.");

        if (
          store.state().managedModes &&
          !store.state().managedModes?.includes(action.mode)
        )
          throw Error("This mode is disabled by managed policy.");
        const run = store.get(action.id);

        if (action.interruptTurn !== undefined) {
          if (
            run.remote ||
            run.cloud ||
            run.paired ||
            run.archived ||
            run.design ||
            run.provider === "example" ||
            run.status !== "running" ||
            run.queue?.items.length ||
            action.editRule ||
            action.policy ||
            (run.permission ?? "standard") !== action.expected
          )
            throw Error("Run changed. Reopen permissions.");
          act(
            Action.cases.Stop.make({ id: run.id, turn: action.interruptTurn }),
          );
        }

        return permissions.change(action);
      },
      DecidePermission: permissions.decide,
      ThreadSettings: ({ settings }) => {
        if (settings.revision !== store.state().threadSettings.revision)
          throw Error(
            "Thread settings changed. Reopen settings and try again.",
          );

        if (
          Object.keys(settings.permissions?.projects ?? {}).some(
            (id) => !projects.some((p) => p.id === id),
          )
        )
          throw Error("A project was removed. Reopen thread settings.");
        const issue = settingsIssue(settings);

        if (issue) throw Error(issue);
        store.setThreadSettings({
          ...settings,
          revision: settings.revision + 1,
        });

        return "";
      },
      AutoSettle: ({ id, never }) => {
        const run = store.get(id);
        store.save({ ...run, triage: { ...(run.triage ?? awake), never } });

        return id;
      },
      Snooze: (a) => sidebar(a).id,
      Sidebar: (a) => sidebar(a).id,
      UndoSidebar: (a) => sidebar(a).id,
      Models: (action) => {
        store.setModels(changeModels(store.state(), action));

        return "";
      },
      WatchPull: () => {
        throw Error("Use the asynchronous PR watch handler.");
      },
      PreparePull: () => {
        throw Error("Use the pull request checkout handler.");
      },
      StartModels: () => {
        throw Error("Use the multiple model handler.");
      },
      Publish: () => {
        throw Error("Use the publication handler.");
      },
      Files: () => {
        throw Error("Use the file handler.");
      },
      Git: () => {
        throw Error("Use the Git handler.");
      },
      ConnectRunner: useRemote,
      BindRunner: useRemote,
      DeleteRunner: useRemote,
      CheckRunner: useRemote,
      StartRunner: useRemote,
      RefreshRunner: useRemote,
      StartCloud: useCloud,
      CheckCloud: useCloud,
      RefreshCloud: useCloud,
      AttachHtml: (action) => {
        const run = store.get(action.id);

        if (run.remote) throw Error("Add previews on the runner.");

        if (run.status === "running")
          throw Error("Wait for the current stage to finish.");
        const card = checked(action.card);
        store.save(
          append(run, { ...entry(run.stage, "html", card.title), card }),
        );

        return run.id;
      },

      DeleteScratch: ({ id, version, archive }) => {
        const run = store.get(id);

        if (
          run.sideChat ||
          run.project !== scratchId ||
          !run.folder ||
          !run.archived ||
          version !== run.updated ||
          archive !== (run.sidebarVersion ?? "") ||
          run.status === "running" ||
          run.status === "waiting" ||
          publishing.has(id)
        )
          throw Error(
            "Reopen the archived scratch thread to review it before deleting.",
          );
        store.deleteScratch(id);

        return id;
      },
      Promote: ({ id }) => {
        const run = store.get(id);

        if (
          run.sideChat ||
          run.project !== scratchId ||
          !run.folder ||
          run.archived ||
          run.status === "running" ||
          run.status === "waiting" ||
          publishing.has(id) ||
          occupant(runs, run, publishing)
        )
          throw Error("Choose an idle scratch thread.");

        if (projects.some((p) => p.path === run.cwd))
          throw Error("This folder is already a project.");
        const { project, base } = files.promote(run);
        store.saveAll(
          runs
            .filter(
              (peer) => peer.project === scratchId && sameWorkspace(peer, run),
            )
            .map((peer) => ({
              ...peer,
              project: project.id,
              branch: project.branch,
              base,
              folder: !!project.folder,
            })),
          project,
        );

        return id;
      },
      InitializeGit: ({ project: id }) => {
        const p = project(id);

        if (!p.folder) throw Error("Choose a folder project.");
        const local = runs.filter((r) => r.project === id && r.folder);

        if (
          local.some(
            (r) =>
              r.status === "running" ||
              r.status === "waiting" ||
              publishing.has(r.id),
          )
        )
          throw Error("Finish active work in this folder first.");
        const { project: next, base } = files.initializeGit(p);
        store.saveAll(
          local.map((r) => ({
            ...r,
            folder: false,
            base,
            branch: next.branch,
          })),
          next,
        );

        return id;
      },
      CreateProject: () => {
        throw Error("Use the project creation handler.");
      },
      Add: (action) => {
        if (!action.path.trim()) throw Error("Enter an absolute project path.");
        const dir = files.resolvePath(action.path);

        const p = action.folder
          ? files.plainProject(dir)
          : inspect(crypto.randomUUID(), dir);

        if (runs.some((r) => r.project === scratchId && r.cwd === p.path))
          throw Error(
            "Use Turn into project on this scratch thread to retain its history.",
          );
        const existing = projects.find((old) => old.path === p.path);

        if (existing) {
          if (existing.profile?.archived)
            throw Error(
              "This project is archived. Restore it in Settings → Projects.",
            );

          if (!p.folder && existing.factoryRevision !== p.revision)
            store.put({ ...p, id: existing.id });

          return existing.id;
        }

        store.put(p);

        return p.id;
      },

      ReloadDefaults: () => {
        store.reloadDefaults();

        return "";
      },
      ProjectWorkflow: (action) => {
        const d = store.currentDefaults();
        const p = project(action.project);

        if (p.folder || d.revision !== action.revision)
          throw Error("Project or defaults changed. Reload before saving.");
        const factories = { ...d.factories };

        if (action.choice) {
          if (
            action.choice !== "direct" &&
            !localFactoryReady(
              selectFactory(p, d, store.state().pstack, action.choice),
            )
          )
            throw Error("Select an available local factory.");
          factories[p.id] = action.choice;
        } else delete factories[p.id];
        store.reloadDefaults({ mode: d.mode, enabled: d.enabled, factories });

        return p.id;
      },
      CreateGlobal: saveDefaults,
      SaveDefaults: saveDefaults,
      FactoryEdit: (action) => {
        if (action.id === "global") {
          const d = store.currentDefaults();

          try {
            if (d.problem) throw Error(d.problem);
            editFactory(d.root, action);
          } finally {
            store.reloadDefaults();
          }

          return action.id;
        }

        const p = project(action.id);

        if (p.folder)
          throw Error("Initialize Git before editing a project factory.");

        try {
          editFactory(p.path, action);
        } finally {
          store.put(inspect(p.id, p.path, p.example));
        }

        return p.id;
      },

      Refresh: (action) => {
        const p = project(action.id);

        if (p.folder)
          throw Error(
            "Use Initialize Git to connect a repository in this folder.",
          );
        const latest = inspect(p.id, p.path, p.example);

        if (
          action.trustRunner &&
          (hosted ||
            p.inherited ||
            latest.factory?.sketchcastRunner !== action.trustRunner)
        ) {
          store.put(latest);
          throw Error("Factory changed. Review the current project runner.");
        }

        store.put(
          latest,
          action.trustRunner === undefined ? undefined : !!action.trustRunner,
        );

        return p.id;
      },

      UpdateProject: ({ id, expected, profile }) => {
        const p = project(id);
        const current = p.profile ?? defaultProfile;

        if (
          current.alias !== expected.alias ||
          current.icon !== expected.icon ||
          current.color !== expected.color ||
          current.archived !== expected.archived
        )
          throw Error(
            "Project settings changed. Reopen the project and try again.",
          );
        const alias = profile.alias.trim();

        if ((profile.alias && !alias) || /[\p{Cc}]/u.test(alias))
          throw Error("Enter a valid project name.");
        store.setProjectProfile(id, { ...profile, alias });

        return id;
      },
      RelocateProject: relocate,
      Remove: (action) => {
        const p = project(action.id);

        if (projectImpact(store.state(), p.id).expected !== action.expected)
          throw Error("Project changed. Review removal again.");

        if (
          runs.some((r) => r.project === p.id && publishing.has(r.id)) ||
          runs.some(
            (r) =>
              r.project === p.id && ["running", "waiting"].includes(r.status),
          )
        )
          throw Error("Stop active runs first.");
        store.remove(p.id);

        return "";
      },

      ReplyQuestion: () => {
        throw Error("Use the asynchronous question handler.");
      },
      Steer: () => {
        throw Error("Use the asynchronous steering handler.");
      },
      RestartSession: ({ id, entries }) => {
        const run = store.get(id);

        if (
          run.remote ||
          !canRestartSession(run) ||
          run.entries.length !== entries ||
          publishing.has(id)
        )
          throw Error(
            "The agent session changed. Check the current conversation before restarting.",
          );
        store.save(
          append(
            run,
            entry(
              "",
              "log",
              "Agent session reset. The next request will use saved conversation history.",
            ),
            { nativeSession: null },
          ),
        );

        return id;
      },
      Goal: (action) => {
        steering.checkIdle(action.id);

        if (publishing.has(action.id))
          throw Error("Wait for the workspace operation to finish.");
        const current = store.get(action.id);

        const {
          next,
          start,
          interrupt: stop,
        } = changeGoal(current, action, providers, (run) =>
          pauseQueue(
            capture(streams.interrupted(run), workers.snapshot, "after"),
          ),
        );

        if (stop) interrupt(action.id);

        if (start) return launch(next);
        store.save(next);

        return action.id;
      },
      Queue: (action) => {
        steering.checkIdle(action.id);

        if (publishing.has(action.id))
          throw Error("Wait for publication to finish.");

        if ("prompt" in action.change)
          referencedRuns(
            runs,
            action.id,
            action.change.prompt,
            action.change.threadAccess,
          );

        if ("attachments" in action.change && action.change.attachments)
          files.verifyUploads(action.change.attachments);

        const { next, start } = changeQueue(
          store.get(action.id),
          action,
          providers,
        );

        if (start?.status === "running") return launch(start);
        store.save(start ?? next);

        return action.id;
      },

      Start: (action) => {
        // The request and its receipt are saved together before dispatch. Forks
        // may copy history, so only the originating run owns a receipt.
        const token = action.submissionId;

        const fingerprint = token
          ? createHash("sha256").update(JSON.stringify(action)).digest("hex")
          : "";

        if (token) {
          for (const run of runs) {
            const receipt = run.entries.find(
              (e) => e.submission?.id === token && e.submission.run === run.id,
            )?.submission;

            if (!receipt) continue;

            if (receipt.fingerprint !== fingerprint)
              throw Error(
                "This submission ID already belongs to a different request.",
              );

            return run.id;
          }
        }

        function accepted(run: Run): Run {
          if (!token) return run;
          const entries = [...run.entries];
          const index = entries.findLastIndex((e) => e.kind === "request");
          entries[index] = {
            ...entries[index],
            submission: { id: token, run: run.id, fingerprint },
          };

          return { ...run, entries };
        }

        if (
          action.draftShell &&
          (hosted ||
            comparison ||
            action.from ||
            action.design ||
            !action.direct ||
            action.attachments?.length ||
            action.threadAccess?.length)
        )
          throw Error("Choose a local direct draft.");

        if (action.threadAccess?.length) {
          if (hosted || action.design || action.provider === "example")
            throw Error("Choose a local agent to reference a thread.");
          referencedRuns(runs, action.from, action.prompt, action.threadAccess);
        }

        if (action.attachments?.length) {
          if ((hosted && !hosted.options) || action.provider === "example")
            throw Error("Choose a local agent for file attachments.");
          files.verifyUploads(action.attachments);
        }

        const prompt = requestText(action.prompt, action.attachments);
        checkChoice(action);
        const objective = checkObjective(prompt, action.provider);

        if (objective && (action.design || (!action.from && !action.direct)))
          throw Error("Use a direct agent for goals.");

        if (action.from) {
          if (publishing.has(action.from))
            throw Error("Wait for publication to finish.");
          const prev = store.get(action.from);

          if (action.sideParent && action.sideParent !== prev.sideChat?.parent)
            throw Error("Check the parent of this side chat.");

          if (prev.sideChat && store.get(prev.sideChat.parent).archived)
            throw Error("Restore the parent before sending a side message.");

          if ((action.mergeToken ?? "") !== (prev.pendingMerge?.token ?? ""))
            throw Error("Fork context changed. Review the message again.");

          if (
            (prev.workspaceVersion ?? "") !== (action.workspaceVersion ?? "") ||
            prev.project !== action.project ||
            prev.archived ||
            prev.cloud ||
            prev.remote ||
            prev.provider === "example" ||
            ["running", "waiting"].includes(prev.status)
          )
            throw Error("This run cannot receive a follow-up.");

          if (
            action.permission &&
            action.permission !== (prev.permission ?? "standard")
          )
            throw Error(
              "Thread permissions changed. Review them before continuing.",
            );

          if (
            clearCommand(action.prompt) &&
            !action.attachments?.length &&
            !hosted
          ) {
            store.save(newSession(prev));

            return prev.id;
          }

          const queue = prev.queue;

          const ready =
            queue?.paused && queue.items.length
              ? {
                  ...prev,
                  queue: {
                    ...queue,
                    paused: false,
                    revision: queue.revision + 1,
                  },
                }
              : prev;

          const current = ready.factory.sketchcastRunner
            ? { ...ready, factory: checkedRunner(ready) }
            : ready;

          return launch(accepted(followUp(current, action, providers)));
        }

        if (sessionCommand(prompt) && !action.attachments?.length)
          throw Error("Use session commands in an existing conversation.");

        const scratch = action.project === scratchId;
        const defaults = store.currentDefaults();
        const old = scratch ? files.scratch(defaults) : project(action.project);

        if (
          old.folder &&
          (hosted || !action.direct || action.design || comparison || base)
        )
          throw Error(
            "Folders without Git require a single local direct agent.",
          );

        const local = old.folder
            ? { ...old, revision: "folder", problem: "" }
            : inspect(old.id, old.path, old.example),
          { project: current, instructions } = scratch
            ? {
                project: old,
                instructions: defaults.enabled
                  ? "Global CLAUDE.md\n" + defaults.text.trim()
                  : "",
              }
            : effective(local, defaults),
          offline = action.provider === "example",
          source = action.factorySelection?.source,
          p = offline
            ? local
            : source
              ? selectFactory(current, defaults, store.state().pstack, source)
              : current;

        if (
          source &&
          (hosted ||
            offline ||
            action.direct ||
            action.design ||
            p.folder ||
            action.factorySelection?.revision !==
              sourceRevision(current, defaults, source, store.state().pstack) ||
            !p.factory)
        ) {
          if (!scratch) store.put(local);
          throw Error(
            "The selected factory is unavailable or changed. Review the workflow before launching.",
          );
        }

        if (
          current.revision !== action.revision ||
          (p.problem && !(action.direct && p.factoryProblem === p.problem)) ||
          p.branch !== old.branch
        ) {
          if (!scratch) store.put(local);
          else store.reloadDefaults();
          throw Error(
            p.problem ||
              "Project changed. Review the refreshed settings before launching.",
          );
        }

        if (action.design && (offline || action.provider === "factory"))
          throw Error("Choose Codex or Claude Code to design a factory.");

        if (
          action.direct &&
          (offline || action.design || action.provider === "factory")
        )
          throw Error("Choose an agent for a direct thread.");

        if (
          !action.direct &&
          !action.design &&
          !hosted &&
          !permitted(p.factory, "local")
        )
          throw Error(
            "Choose an allowed factory environment or a direct agent.",
          );

        if (!action.design && !action.direct && p.factory?.sketchcastRunner) {
          if (
            hosted ||
            comparison ||
            p.inherited ||
            !runnerTrusted(old) ||
            old.factory?.sketchcastRunner !== p.factory.sketchcastRunner
          )
            throw Error(
              "Enable this project’s local factory runner before sending.",
            );

          if (
            action.provider !== "factory" ||
            action.model ||
            action.effort ||
            action.speed
          )
            throw Error("Sketchcast chooses its own workers and models.");

          if (action.attachments?.length || action.threadAccess?.length)
            throw Error("The project runner accepts text requests only.");

          if (
            (action.permission ?? "standard") !== "standard" ||
            (store.state().managedModes &&
              !store.state().managedModes?.includes("full"))
          )
            throw Error(
              "This runner needs unrestricted local commands. Check your permission settings.",
            );
        } else if (!action.design && !action.direct && p.factory?.warning)
          throw Error(p.factory.warning);

        const factory =
          action.design || action.direct
            ? chatFactory(action.provider)
            : (trial?.factory ?? p.factory ?? chatFactory(action.provider));

        if (action.provider === "example") {
          if (
            !p.example ||
            !workers.demo ||
            !p.factory ||
            p.factory.start.some((e) => e.when) ||
            p.factory.steps.some((s) => s.edges.some((e) => e.when))
          )
            throw Error("Choose a real agent for custom requests.");
        } else {
          if (action.provider === "factory" && !p.factory)
            throw Error("No factory found.");

          const needed =
            action.provider === "factory"
              ? factory.workers.map((w) => w.provider)
              : [action.provider];

          for (const name of needed)
            if (!providers.includes(name))
              throw Error("Missing CLI for " + name);
        }

        const id = hosted?.id ?? crypto.randomUUID(),
          now = Date.now();

        const join = joinGroup(runs, action.draftGroup, now);

        const workspace = p.folder
          ? {
              cwd: files.openFolder(p, id, promptSummary(prompt)),
              base: "",
              branch: "",
              folder: true,
              inPlace: true,
            }
          : files.checkout(
              p,
              id,
              base,
              hosted || offline || trial
                ? undefined
                : store.state().daily?.projects[p.id],
            );

        const paired = hosted?.options ? { paired: hosted.options } : {};

        const run: Run = {
          id,
          ...workspace,
          ...(trial ? { evaluation: trial.id } : undefined),
          permission: hosted
            ? hosted.options?.permissions
              ? (action.permission ?? "standard")
              : "standard"
            : action.design || offline
              ? "standard"
              : (action.permission ??
                defaultPermission(store.state().threadSettings, p.id)),
          ...paired,
          project: p.id,
          inherited:
            action.design || action.direct || factory.builtIn
              ? false
              : (p.inherited ?? false),
          instructions: offline ? "" : instructions,
          instructionSource: p.instructionSource ?? "",
          provider: action.provider,
          model: action.model,
          ...modelOptions(action.effort, action.speed),
          title: promptSummary(prompt.trim().split("\n")[0]).slice(0, 64),
          stage: "",
          factory,
          entries: [
            requestEntry(prompt, action.attachments, action.threadAccess),
          ],
          created: now,
          updated: now,
          status: "running",
          diff: "",
          archived: false,
        };

        if (action.draftShell) {
          store.save(
            join({
              ...run,
              status: "ready",
              entries: [],
              title: "Terminal draft",
            }),
          );

          return id;
        }

        const setup =
          trial ||
          hosted ||
          p.folder ||
          action.design ||
          !store
            .state()
            .scripts?.[p.id]?.items.some((s) => s.runOnWorktreeCreate)
            ? undefined
            : actions.setup;

        const linked =
          trial || hosted || action.design ? run : detectIssues(run, prompt);

        if (comparison)
          return launch(
            accepted(join({ ...linked, comparison })),
            false,
            setup,
          );

        return launch(
          accepted(
            join(action.design ? { ...run, design: action.design } : linked),
          ),
          false,
          setup,
        );
      },

      RetryFactory: (action) => {
        const run = store.get(action.id);
        const target = retryTarget(run);

        if (!target || run.updated !== action.version)
          throw Error(
            "This factory attempt is no longer available. Review the latest run.",
          );

        if (publishing.has(run.id))
          throw Error("Wait for publication to finish.");

        if (run.execution?.pid && workers.processAlive?.(run.execution.pid))
          throw Error("The earlier provider process may still be running.");

        if (target.kind === "checkpoint") {
          if (!run.execution)
            throw Error("The checkpoint is no longer available.");

          const problem = checkpointProblem(
            run,
            run.execution,
            store.state(),
            workers,
          );

          if (problem)
            throw Error(
              problem + " Start a new request to review the current workspace.",
            );
          const { deferred: _deferred, ...saved } = run.execution;

          return launch(
            append(
              { ...run, execution: saved },
              entry(run.stage, "log", "Resuming saved factory checkpoint"),
              { status: "running" },
            ),
            checkpointResume(run.execution),
          );
        }

        const next = append(
          run,
          entry(
            run.stage,
            "log",
            target.kind === "route"
              ? "Retrying route from " + target.label
              : "Retrying " + target.label,
          ),
          { status: "running" },
        );

        // An explicit retry replaces a failed or invalid reply.
        return launch({ ...next, execution: null }, target.kind);
      },

      Answer: (action) => {
        const run = store.get(action.id);

        if (run.remote) throw Error("Use the remote handler.");

        if (
          run.status !== "waiting" ||
          factoryQuestion(run) ||
          run.updated !== action.version
        )
          throw Error("This approval is no longer pending.");

        // The review may have been open while a shell changed the files.
        // Refresh the persisted evidence and require a new, versioned decision.
        if (action.approve && !run.cloud && run.factory.path && !run.paired) {
          const point = run.checkpoints?.at(-1);

          const expected =
            point?.index ===
            run.entries.findLastIndex((e) => e.kind === "request")
              ? point.after
              : undefined;

          const actual = expected && workers.snapshot?.(run);
          const diff = workers.changes(run);

          if (
            diff !== run.diff ||
            (expected &&
              actual &&
              (expected.tree !== actual.tree || expected.head !== actual.head))
          ) {
            const warning =
              "Worktree changed since review. Check the refreshed changes before approving.";

            store.save(
              append(
                capture(run, workers.snapshot, "after"),
                entry(run.stage, "log", warning),
                { diff },
              ),
            );
            throw Error(warning);
          }
        }

        const answer = entry(
          run.stage,
          "answer",
          (action.approve ? "Approved" : "Rejected") +
            (action.note ? " · " + action.note : ""),
        );

        const report = run.entries.findLastIndex(
          (e) => e.kind === "result" && e.stage === run.stage,
        );

        const next = append(
          run,
          action.approve && run.factory.builtIn && report >= 0
            ? { ...answer, approvedReport: report }
            : answer,
          { status: action.approve ? "running" : "cancelled" },
        );

        if (action.approve)
          return launch(checkpoint(next, "approved", workers), "route");
        store.save(forget(pauseQueue(next)));

        return next.id;
      },

      Stop: (action) => {
        const run = store.get(action.id);

        if (run.remote) throw Error("Use the remote handler.");

        if (run.cloud) throw Error("Cancel the workflow on GitHub.");

        if (
          action.turn !== undefined &&
          run.entries.findLastIndex((e) => e.kind === "request") !== action.turn
        )
          throw Error("A different turn is running.");

        if (!["running", "waiting"].includes(run.status))
          throw Error("This run has already stopped.");
        store.save(
          append(
            pauseQueue(
              forget(
                run.status === "running"
                  ? capture(streams.interrupted(run), workers.snapshot, "after")
                  : run,
              ),
            ),
            entry(run.stage, "log", "Stopped by you."),
            {
              status: "cancelled",
              nativeSession: run.nativeSession
                ? { ...run.nativeSession, interrupted: true }
                : null,
              goal: pauseGoal(run, true).goal ?? null,
            },
          ),
        );
        interrupt(action.id);

        return run.id;
      },

      Rename: (action) => {
        const run = store.get(action.id);

        if (!action.title.trim()) throw Error("Enter a thread title.");
        store.save({ ...run, title: action.title.trim().slice(0, 100) });

        return run.id;
      },

      ChangeIssue: ({ id, url, operation }) => {
        store.save(changeIssue(store.get(id), url, operation));

        return id;
      },
      LinkPull: ({ id, pull, link }) => {
        const next = linkPull(store.get(id), pull, link);
        store.save(link ? next : forget(next, pull));

        return id;
      },
      Organize: (a) => sidebar(a).id,
      Archive: (a) => sidebar(a).id,
    });
  }

  let initialized = false;

  function initialize(registered?: ReadonlySet<string>) {
    if (initialized) return;
    initialized = true;

    for (const p of store.state().projects) {
      if (!p.example && !p.folder) {
        try {
          const latest = inspect(p.id, p.path);

          if (
            latest.githubRepo !== p.githubRepo ||
            latest.actionsRepo !== p.actionsRepo ||
            latest.revision !== (p.factoryRevision ?? p.revision) ||
            latest.factoryProblem !== p.factoryProblem
          )
            store.put(latest);
        } catch {
          /* Offline projects remain available in history. */
        }
      }
    }

    for (const run of store.state().runs) {
      if (run.status === "running") {
        if (run.remote) remote.watch(run.id);
        else if (run.cloud) cloud.resume(run);
      } else if (!run.remote && run.queue?.items.length && !run.queue.paused)
        store.save(pauseQueue(run));
    }

    function restart(first: boolean) {
      const runs = store.state().runs;

      let slots =
        3 -
        runs.filter(
          (r) =>
            r.status === "running" &&
            r.execution?.recoveries &&
            !r.execution.deferred,
        ).length;

      if (first) slots = 3;
      let pending = false;
      const now = Date.now();

      for (const run of runs) {
        if (
          run.remote ||
          run.cloud ||
          run.status !== "running" ||
          (!first && !run.execution?.deferred)
        )
          continue;
        let reason;

        try {
          if (
            registered
              ? !run.paired || !registered.has(run.project)
              : run.paired
          )
            reason = "The original runner checkout is no longer registered.";
          else
            reason = recover(
              run,
              store.state(),
              workers,
              launch,
              (r) => store.save(r),
              now,
              slots > 0,
            );

          if (reason === "pending") {
            pending = true;
            continue;
          }

          if (!reason) {
            slots--;
            continue;
          }
        } catch {
          reason = "The saved execution could not be restarted safely.";
        }

        store.save(
          append(
            pauseQueue(pauseGoal(capture(run, workers.snapshot, "after"))),
            entry(
              run.stage,
              "error",
              "Interrupted by server shutdown. " +
                reason +
                " Inspect the worktree before continuing.",
            ),
            {
              status: "interrupted",
              nativeSession: run.nativeSession
                ? { ...run.nativeSession, interrupted: true }
                : null,
            },
          ),
        );
      }

      return pending;
    }

    if (restart(true))
      Effect.runSync(
        Effect.forkIn(
          Effect.gen(function* () {
            do {
              yield* Effect.sleep("2 seconds");
            } while (restart(false));
          }),
          scope,
        ),
      );
  }

  async function handle(
    action: Action,
    hasSession: (id: string) => boolean = () => false,
  ) {
    if (
      Action.isAnyOf([
        "Files",
        "SideChat",
        "Delegate",
        "BranchThread",
        "CheckRewind",
        "Rewind",
        "CheckFolder",
        "DeleteSide",
      ])(action) &&
      store.get(action.id).remote
    )
      return remote.workspace(action, (id) => store.deleteSide(id));

    if (Action.guards.Daily(action))
      return { id: daily.manage(action, hasSession) };

    if (Action.guards.MoveThread(action)) {
      const id = act(action);
      const moved = store.get(id);

      if (
        store.state().daily?.projects[moved.project]?.setupMoves &&
        moved.inPlace &&
        !moved.folder
      ) {
        publishing.add(id);

        try {
          await actions.setup(moved, undefined, true);
        } catch (error) {
          store.save(
            append(
              store.get(id),
              entry(
                "",
                "error",
                error instanceof Error ? error.message : "Move setup failed.",
              ),
            ),
          );
        } finally {
          publishing.delete(id);
        }
      }

      return { id };
    }

    if (Action.isAnyOf(["CheckRewind", "Rewind"])(action))
      return rewind(action, hasSession);

    if (
      Action.guards.Start(action) &&
      action.from &&
      store.get(action.from).remote
    )
      return remote.handle(action);

    if (
      Action.isAnyOf([
        "Steer",
        "Goal",
        "RestartSession",
        "Queue",
        "ReplyQuestion",
        "DecidePermission",
        "SetPermission",
      ])(action) &&
      store.get(action.id).remote
    )
      return remote.handle(action);

    if (Action.guards.ReplyQuestion(action))
      return questions.deliver(action, files.verifyUploads, (run, resume) => {
        if (publishing.has(run.id))
          throw Error("Wait for publication to finish.");

        if (run.factory.sketchcastRunner) checkedRunner(run);

        return resume
          ? launch(checkpoint(run, resume, workers), resume)
          : launch(run);
      });

    if (Action.guards.Steer(action))
      return steering.deliver(action, files.verifyUploads);

    if (isSidebar(action)) return sidebar(action);

    if (Action.guards.WatchPull(action)) return watches.change(action);

    if (Action.guards.PreparePull(action)) {
      const result = await pullThread(store, files, github, action);
      publishing.add(result.id);

      try {
        await actions.setup(store.get(result.id));
      } catch (error) {
        const current = store.get(result.id);
        store.save(
          append(
            current,
            entry(
              "",
              "error",
              error instanceof Error ? error.message : "Project setup failed.",
            ),
            { status: "failed" },
          ),
        );
      } finally {
        publishing.delete(result.id);
      }

      return result;
    }

    if (Action.guards.StartModels(action))
      return startModels(
        action,
        store.state().providers,
        (request, comparison, base) =>
          act(request, undefined, comparison, base),
        (id) => store.get(id).base,
      );

    if (Action.guards.TransferSession(action))
      return { id: await sessions.transfer(action) };

    if (Action.guards.CreateProject(action)) {
      const project = await files.createProject(
        action.name,
        action.source,
        action.parent,
      );

      store.put(project);

      return { id: project.id };
    }

    if (Action.guards.Publish(action)) {
      if (store.get(action.id).folder)
        throw Error("Initialize Git before publishing.");

      if (occupant(store.state().runs, store.get(action.id), publishing))
        throw Error(
          "Another thread is using this folder. Wait for it to finish.",
        );

      if (publishing.has(action.id))
        throw Error("Publication already in progress.");
      const owner = store.get(action.id).project;

      const creating =
        Publication.guards.ConnectOrigin(action.publication) ||
        Publication.guards.CreateOrigin(action.publication);

      if (
        creating &&
        store
          .state()
          .runs.some((r) => r.project === owner && publishing.has(r.id))
      )
        throw Error("Wait for publication to finish.");
      publishing.add(action.id);

      try {
        const event = await publish(
          store.get(action.id),
          action,
          files,
          github,
        );

        const current = store.get(action.id);
        const git = files.review(current, GitRequest.cases.Status.make({}));
        const project = store.state().projects.find((p) => p.id === owner);

        if (
          project &&
          (creating ||
            Publication.isAnyOf(["Pull", "SyncPull"])(action.publication))
        )
          store.put(
            inspect(owner, project.path, project.example, project.folder),
          );

        const next =
          event.pull && !event.pull.head && !current.archived
            ? append(linkPull(current, event.pull, true), event)
            : append(current, event);

        store.save(
          current.checkoutPull && event.pull?.head
            ? {
                ...next,
                checkoutPull: {
                  ...current.checkoutPull,
                  head: event.pull.head,
                },
              }
            : next,
        );

        return { id: action.id, git };
      } finally {
        publishing.delete(action.id);
      }
    }

    if (Action.guards.Git(action) || Action.guards.Files(action)) {
      const run = store.get(action.id);

      if (run.missing || run.cloud || run.remote)
        throw Error("Choose a local worktree.");

      if (
        "revision" in action.request &&
        (publishing.has(action.id) ||
          run.status === "running" ||
          run.status === "waiting" ||
          occupant(store.state().runs, run, publishing) ||
          run.archived)
      )
        throw Error(
          "Finish the run and restore the thread before editing files or changing Git state.",
        );

      if (Action.guards.Files(action))
        return {
          id: run.id,
          files: files.worktreeFiles(run.cwd, action.request, run.folder),
        };

      if (run.folder) throw Error("Initialize Git before reviewing changes.");

      if (GitRequest.guards.SwitchBranch(action.request)) {
        const { projects, runs } = store.state();
        const peers = runs.filter((other) => sameWorkspace(other, run));

        if (peers.some((other) => other.checkoutPull || hasSession(other.id)))
          throw Error(
            "Close workspace terminals first. PR checkouts stay on their review branch.",
          );
        const project = projects.find((p) => p.path === run.cwd);
        const git = files.review(run, action.request);
        const base = git.history[0].sha;
        store.saveAll(
          peers.map((peer) =>
            append(
              pauseQueue(peer),
              entry(
                "",
                "log",
                "Switched from " + peer.branch + " to " + git.branch,
              ),
              {
                branch: git.branch,
                base,
                diff: "",
                workspaceVersion: crypto.randomUUID(),
                nativeSession: null,
                rewindDraft: null,
                sidebarVersion: crypto.randomUUID(),
              },
            ),
          ),
          project
            ? inspect(project.id, project.path, project.example)
            : undefined,
        );

        return { id: run.id, git };
      }

      return { id: run.id, git: files.review(run, action.request) };
    }

    if (isCloudAction(action)) return cloud.handle(action);

    if (
      isRunnerAction(action) ||
      (isRunControl(action) && store.get(action.id).remote)
    )
      return remote.handle(action);

    return { id: act(action) };
  }

  function triage(shellOpen: (id: string) => boolean) {
    const busy = (id: string) => publishing.has(id) || shellOpen(id);

    return {
      tick: () => timers(store, busy),
      checkPulls: settlement(store, github, busy),
    };
  }

  return {
    store,
    streams,
    steering,
    permissions,
    daily,
    sessions,
    transfers: remote.transfers,
    runnerSkills: remote.skills,
    runnerModels: remote.models,
    runnerScript: remote.script,
    runnerPreview: remote.preview,
    runnerDocument: remote.document,
    actions,
    act,
    initialize,
    handle,
    checkWatches: watches.tick,
    triage,
  };
}

export type RunService = ReturnType<typeof runService>;
