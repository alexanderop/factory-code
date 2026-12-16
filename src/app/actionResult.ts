import {
  currentSurface,
  syncSurface,
} from "../features/workspacePanel/state.ts";
import {
  afterSteer,
  clearSubmittedDraft,
} from "../features/threads/steering.ts";
import { defaultPreview, besideFiles } from "../features/viewer/state.ts";
import { FileRequest } from "../../shared/files.ts";
import { setupBrief } from "../features/studio/setup.ts";
import { opened, deleted, sentSide } from "../features/sideChats/update.ts";
import { SidebarChange } from "../../shared/sidebar.ts";
import { ModelChange } from "../../shared/models.ts";
import { modelTitle } from "../features/models/catalog.ts";
import { GitRequest, Publication } from "../../shared/git.ts";
import {
  Action,
  QueueChange,
  hasProjectFactory,
} from "../../shared/contracts.ts";
import {
  checkoutKey,
  activeDraft,
  draftAddress,
  choose,
  defaultsForm,
  dropScratchHistory,
  fresh,
  modeFor,
  projectOf,
  type Model,
  type Msg,
} from "./model.ts";

// HTTP responses and live snapshots can arrive in either order. Scope the
// cleanup to the reviewed project even if another thread is open.
export function forgetProject(m: Model, id: string, previous: Model["data"]) {
  const threads = new Set(
    previous.runs.filter((r) => r.project === id).map((r) => r.id),
  );

  const keep = (key: string) =>
    !threads.has(key) && draftAddress(key)?.project !== id;

  const remaining = {
    ...m,
    edits: m.edits.filter((e) => e.id !== id),
    documents: m.documents.filter((d) => !threads.has(d.id)),
    projectFilter: m.projectFilter === id ? "" : m.projectFilter,
    discards: m.discards.filter((d) => keep(d.key)),
    drafts: Object.fromEntries(
      Object.entries(m.drafts).filter(([key]) => keep(key)),
    ),
  };

  if (m.project !== id) return remaining;

  return fresh(
    { ...remaining, draft: "", note: "", commitMessage: "", attachments: [] },
    "",
  );
}

export function actionResult(
  current: Model,
  {
    id,
    batch,
    addedProject,
    receipt,
    action,
    defaults,
    plan,
    remotePlan,
    rewindPlan,
    git,
    files,
  }: Extract<Msg, { _tag: "Done" }>,
): Model {
  const receipts = receipt
    ? [
        ...current.receipts.filter(
          (r) =>
            r.label === receipt.label &&
            r.expires > Date.now() &&
            !r.ids.some((id) => receipt.ids.includes(id)),
        ),
        receipt,
      ]
    : current.receipts;

  const idle = {
    ...current,
    receipts,
    discards: receipt ? [] : current.discards,
    busy: false,
    sendingDraft: "",
    afterSend: null,
  };

  // A local send leaves navigation available while the worktree starts.
  // Never clear or switch away from another draft when the reply arrives.
  if (
    current.sendingDraft &&
    current.sendingDraft !== activeDraft(current) &&
    (Action.guards.Start(action) || Action.guards.StartModels(action))
  ) {
    const drafts = { ...idle.drafts };
    const original = drafts[current.sendingDraft];

    if (
      original?.text === action.prompt &&
      (original.attachments?.length ?? 0) ===
        (action.attachments?.length ?? 0) &&
      !original.attachments?.some(
        (file, i) => file.id !== action.attachments?.[i]?.id,
      ) &&
      (Action.guards.Start(action) || (batch && !batch.error))
    ) {
      if (original.note || original.commit)
        drafts[current.sendingDraft] = {
          ...original,
          text: "",
          attachments: [],
        };
      else delete drafts[current.sendingDraft];
    }

    return { ...idle, drafts, error: batch?.error ?? "" };
  }

  const ready = { ...idle, error: "" };
  const closed = { ...ready, modal: "", note: "" };

  // HTTP can complete before the live project list arrives. A fallback to
  // projects[0] here would open the wrong checkout and its workflow.
  function added(base: Model) {
    if (
      !addedProject ||
      addedProject.id !== id ||
      base.data.projects.some((p) => p.id === id)
    )
      return fresh(base, id || base.project);

    return fresh(
      {
        ...base,
        data: { ...base.data, projects: [...base.data.projects, addedProject] },
      },
      id,
    );
  }

  function sent() {
    const base = {
      ...closed,
      discards: current.discards.filter((d) => d.key !== activeDraft(current)),
      draft: "",
      attachments: [],
      afterSend: null,
    };

    if (current.afterSend === null) {
      const next = choose({ ...base, filter: "Threads" }, id);

      if (
        id !== current.thread ||
        (!besideFiles(current) && currentSurface(current) !== "Files")
      )
        return next;

      return {
        ...next,
        section: current.section,
        openPath: current.openPath,
        folder: current.folder,
        fileFilter: current.fileFilter,
        paths: current.paths,
        fileIndex: current.fileIndex,
        filePreview: current.filePreview,
        viewer: current.viewer,
        shell: current.shell,
      };
    }

    if (
      current.afterSend &&
      current.data.runs.some(
        (run) => run.id === current.afterSend && !run.archived,
      )
    )
      return choose(base, current.afterSend);

    const next = fresh(
      base,
      current.project,
      current.draftGroup,
      current.draftSlot,
    );

    return current.thread || next.workflow !== current.workflow
      ? next
      : {
          ...next,
          draftEpoch: current.draftEpoch + 1,
          workflow: current.workflow,
          provider: current.provider,
          model: current.model,
          effort: current.effort,
          speed: current.speed,
        };
  }

  function environments() {
    const next = { ...ready, modal: "Environments" };

    if (current.runner === "local" || current.runner === "github") return next;

    return {
      ...next,
      runner: "local",
      ...modeFor(current, hasProjectFactory(projectOf(current))),
    };
  }

  function stillEditing(target: string, prompt: string) {
    return (
      current.project === id &&
      !current.thread &&
      current.runner === target &&
      current.draft === prompt
    );
  }

  return Action.match(action, {
    CheckRewind: () =>
      rewindPlan && current.thread === id
        ? { ...ready, modal: "Edit from here", rewindPlan }
        : ready,
    Rewind: () => {
      if (!rewindPlan || current.thread !== id) return ready;
      const next = { ...closed, rewindPlan: null };

      if (current.draft.trim() || current.attachments.length) return next;

      return {
        ...next,
        draft: rewindPlan.prompt,
        attachments: rewindPlan.attachments,
        recall: -1,
        draftEpoch: current.draftEpoch + 1,
      };
    },
    TransferSession: () =>
      choose({ ...closed, projectFilter: "", filter: "Threads" }, id),
    Delegate: () => ({ ...ready, delegateTask: "" }),
    SideChat: (action) => opened(ready, id, action),
    DeleteSide: () => deleted({ ...ready, modal: "" }, id),
    MergeBack: ({ id: source, target }) =>
      current.thread === source
        ? choose({ ...closed, projectFilter: "", filter: "Threads" }, target)
        : ready,
    DiscardMerge: () => closed,
    BranchThread: ({ id: source }) =>
      current.thread === source && current.modal === "Start related thread"
        ? choose({ ...closed, projectFilter: "", filter: "Threads" }, id)
        : ready,
    CheckFolder: () => closed,
    MoveThread: () => ({ ...closed, projectFilter: "" }),
    DeleteScratch: ({ id }) => dropScratchHistory(closed, id),
    Promote: () => ({
      ...closed,
      project:
        current.data.runs.find((r) => r.id === current.thread)?.project ??
        current.project,
      projectFilter: "",
    }),
    InitializeGit: () => closed,
    Models: ({ change }) =>
      ModelChange.guards.Save(change) ||
      (ModelChange.guards.Delete(change) &&
        current.modelId === change.model &&
        current.modelProvider === change.provider)
        ? { ...ready, modelId: "", modelLabel: "" }
        : ready,
    StartModels: ({ models, project, prompt }) => {
      if (
        current.thread ||
        project !== current.project ||
        prompt !== current.draft
      )
        return idle;

      if (!batch)
        return {
          ...idle,
          error:
            "Check the sidebar for the requested runs before sending again.",
        };

      if (batch.error) {
        const [first, ...comparisons] = models.slice(batch.ids.length);

        return {
          ...ready,
          modal: "",
          provider: first.provider,
          model: first.model,
          effort: first.effort ?? "",
          speed: first.speed ?? "",
          comparisons,
          error:
            "Started " +
            batch.ids.length +
            " of " +
            models.length +
            " runs. " +
            modelTitle(first) +
            " could not start. Only unsent models remain in the draft. " +
            batch.error,
        };
      }

      return sent();
    },
    DecidePermission: () => ready,
    SetPermission: () => ({ ...ready, modal: "" }),
    ReplyQuestion: () => ready,
    Steer: (action) => afterSteer(ready, action, ""),
    Queue: (action) => queueResult(ready, action),
    Publish: ({ publication }) =>
      id === current.thread
        ? {
            ...ready,
            modal: "",
            section: "Activity",
            pullBody: "",
            git: git ?? current.git,
            ...(Publication.isAnyOf(["Pull", "SyncPull"])(publication)
              ? {
                  openPath: "",
                  paths: [],
                  documents: current.documents.filter(
                    (d) => d.id !== id || d.text !== d.draft,
                  ),
                }
              : undefined),
          }
        : idle,
    Files: ({ request }) => {
      if (!files || id !== current.thread) return idle;
      const { file } = files;

      const moved = FileRequest.guards.Move(request);
      const changed = moved || FileRequest.guards.Create(request);

      if (!file)
        return {
          ...ready,
          paths: files.paths,
          ...(moved
            ? {
                modal: "",
                openPath: request.destination,
                folder: "",
                fileFilter: "",
                git: null,
              }
            : undefined),
        };

      const run = current.data.runs.find((r) => r.id === id);
      const read = FileRequest.guards.Read(request);
      const old = current.openPath === file.path;

      const preview =
        old || !read ? current.filePreview : defaultPreview(id, file.path);

      const documents = current.documents.filter(
        (d) => (d.id !== id || d.path !== file.path) && d.text !== d.draft,
      );

      return {
        ...ready,
        documents: [
          ...documents,
          {
            ...file,
            id,
            draft: file.text,
            ...(run && { checkout: checkoutKey(run) }),
          },
        ],
        ...(changed
          ? {
              paths: files.paths,
              modal: "",
              folder: file.path.slice(0, file.path.lastIndexOf("/") + 1),
              fileFilter: "",
              git: null,
            }
          : undefined),
        openPath: file.path,
        fileReload: current.fileReload + 1,
        filePreview: current.fileJump ? "" : preview,
        section:
          read &&
          currentSurface(current) !== "Files" &&
          (current.section === "Changes" || current.section === "Activity")
            ? "Files"
            : current.section,
        reviewSelection: null,
      };
    },
    Git: ({ request }) => {
      if (id !== current.thread || !git) return idle;

      if (GitRequest.guards.SwitchBranch(request))
        return {
          ...ready,
          modal: current.modal === "Switch branch" ? "" : current.modal,
          git,
          gitTab: "Working tree",
          diffTool: "",
          diffIndex: 0,
          reviewSelection: null,
          paths: [],
          openPath: "",
          fileReload: current.fileReload + 1,
        };
      const committed = GitRequest.guards.Commit(request);

      const inspect = GitRequest.guards.InspectTurn(request);

      const tab = inspect
        ? "Turn changes"
        : committed || GitRequest.guards.InspectCommit(request)
          ? "Commits"
          : GitRequest.guards.Stage(request)
            ? "Staged"
            : GitRequest.guards.Unstage(request) ||
                current.gitTab === "Recorded" ||
                current.gitTab === "Turn changes"
              ? "Working tree"
              : current.gitTab;

      return {
        ...ready,
        git,
        gitTab: tab,
        diffTool: inspect ? (request.tool ?? "") : "",
        diffIndex: 0,
        reviewSelection: null,
        section: inspect ? "Changes" : current.section,
        commitMessage: committed ? "" : current.commitMessage,
      };
    },
    CreateProject: () =>
      ["New repository", "Clone repository"].includes(current.modal)
        ? added({ ...closed, projectFilter: "", repoName: "", repoUrl: "" })
        : idle,
    Add: () => added(closed),
    Archive: () => fresh(closed, id || closed.project),
    WatchPull: ({ id: thread }) =>
      ready.modal === "Watch pull request" && ready.thread === thread
        ? { ...ready, modal: "Linked items", query: "" }
        : ready,
    ChangeIssue: ({ id: thread }) =>
      thread === ready.thread
        ? syncSurface({
            ...ready,
            query: ready.modal === "Linked items" ? "" : ready.query,
            panelLink:
              currentSurface(ready) === "Linked items" ? "" : ready.panelLink,
          })
        : ready,
    LinkPull: ({ id: thread }) =>
      thread === ready.thread &&
      (ready.modal === "Linked items" ||
        currentSurface(ready) === "Linked items")
        ? { ...ready, query: "", panelLink: "" }
        : ready,
    Sidebar: (a) => {
      const base = { ...ready, modal: "", heading: "", marked: [], anchor: "" };

      return SidebarChange.guards.Archive(a.change) &&
        a.targets.some((t) => t.id === current.thread)
        ? fresh(base, base.project)
        : base;
    },
    UndoSidebar: () => ({ ...ready, receipts: [], modal: "" }),
    MarkRead: () => ({
      ...ready,
      modal: "",
      heading: "",
      marked: [],
      anchor: "",
    }),
    Snooze: () => ({ ...ready, modal: "" }),
    AutoSettle: () => ready,
    TaskCheck: () => ready,
    Plan: () => closed,
    Daily: () => ({ ...ready, dailyForm: {} }),
    ThreadSettings: () => ({ ...ready, modal: "Settings" }),
    Organize: () => ({ ...ready, modal: "" }),
    Rename: () => ({ ...ready, modal: "" }),
    Refresh: () => (current.modal === "Projects" ? ready : closed),
    RelocateProject: () => closed,
    UpdateProject: ({ id, profile }) => {
      const updated = {
        ...ready,
        projectDraft: profile,
        originalProfile: profile,
        modal:
          current.modal === "Project menu" || current.modal === "Remove project"
            ? ""
            : current.modal,
      };

      if (!profile.archived || updated.thread || updated.project !== id)
        return updated;

      const next = updated.data.projects.find(
        (p) => p.id !== id && !p.profile?.archived,
      );

      return {
        ...fresh(updated, next?.id ?? updated.data.scratch?.id ?? ""),
        modal: updated.modal,
      };
    },
    RestartSession: ({ id }) =>
      id === current.thread ? { ...closed, query: "" } : idle,
    Goal: ({ prompt, id }) =>
      current.thread === id
        ? { ...closed, draft: current.draft === prompt ? "" : current.draft }
        : idle,
    Stop: () => closed,
    RetryFactory: () => closed,
    Answer: () => closed,
    ProjectWorkflow: () => ready,
    SaveDefaults: () => closed,
    Remove: ({ id }) =>
      forgetProject(
        {
          ...closed,
          data: {
            ...closed.data,
            projects: closed.data.projects.filter((p) => p.id !== id),
            runs: closed.data.runs.filter((r) => r.project !== id),
          },
        },
        id,
        closed.data,
      ),
    AttachHtml: () => ({
      ...closed,
      section: "Activity",
      html: "",
      expanded: "",
      codeIndex: "",
    }),
    CreateGlobal: () => ({
      ...closed,
      defaultsRevision: defaults.revision,
      modal: "Global defaults",
    }),
    ReloadDefaults: () => ({
      ...closed,
      ...defaultsForm(defaults),
      modal: "Global defaults",
    }),
    FactoryEdit: ({ save }) =>
      save
        ? {
            ...closed,
            edits: closed.edits.filter((e) => e.id !== id),
            studioTab: "Saved",
          }
        : { ...closed, studioTab: "Review" },
    PreparePull: ({ project, pull }) => {
      const { pulls } = current;

      if (
        current.modal !== "Work on PR" ||
        project !== pulls.project ||
        pull.repo !== pulls.repo ||
        pull.number !== pulls.number
      )
        return ready;

      const thread = choose(
        { ...ready, modal: "", filter: "Threads", projectFilter: "", project },
        id,
      );

      return { ...thread, draft: pulls.prompt };
    },
    Start: ({ design, provider, from, prompt, sideParent, draftShell }) => {
      if (draftShell)
        return {
          ...choose({ ...closed, draft: "", attachments: [] }, id),
          draft: current.draft,
          attachments: current.attachments,
          shell: true,
          shellFocus: current.shellFocus + 1,
        };

      if (sideParent && from) return sentSide(ready, from, prompt);

      if (
        design &&
        !current.thread &&
        !current.attachments.length &&
        setupBrief(current.draft) === prompt
      )
        return sent();

      return design || provider === "example"
        ? choose({ ...closed, filter: "Threads" }, id)
        : sent();
    },
    ConnectRunner: () => ({ ...ready, modal: "Environments" }),
    BindRunner: environments,
    DeleteRunner: environments,
    RefreshRunner: () => ready,
    RefreshCloud: () => ready,
    CheckRunner: ({ environment, prompt, attachments, permission }) =>
      (permission ?? "standard") === current.runnerPermission &&
      !current.modal &&
      stillEditing(environment, prompt) &&
      JSON.stringify(attachments ?? []) === JSON.stringify(current.attachments)
        ? { ...ready, remotePlan, modal: "Confirm remote run" }
        : idle,
    CheckCloud: ({ prompt }) =>
      stillEditing("github", prompt)
        ? { ...ready, cloudPlan: plan, modal: "Confirm GitHub Actions" }
        : idle,
    StartRunner: ({ token }) =>
      current.remotePlan?.token === token &&
      current.modal === "Confirm remote run"
        ? sent()
        : idle,
    StartCloud: ({ token }) =>
      current.cloudPlan?.token === token &&
      current.modal === "Confirm GitHub Actions"
        ? choose({ ...closed, draft: "", filter: "Threads" }, id)
        : idle,
  });
}

export function queueResult(
  m: Model,
  { id, change }: Extract<Action, { _tag: "Queue" }>,
): Model {
  if (QueueChange.guards.Add(change)) {
    const next = clearSubmittedDraft(m, id, change);

    if (m.thread !== id) return next;

    return {
      ...next,
      modal:
        m.modal === "Queue with thread access" ||
        (m.modal === "Thread goal" && !!change.resumeToken) ||
        m.modal === "Change goal" ||
        m.modal === "Compact context"
          ? ""
          : m.modal,
      queueCollapsed: false,
    };
  }

  if (
    id === m.thread &&
    QueueChange.guards.Edit(change) &&
    m.modal === "Edit queued message" &&
    m.queueItem === change.item
  )
    return {
      ...m,
      modal: "",
      queueText: "",
      queueItem: "",
      queueAttachments: [],
    };

  return m;
}
