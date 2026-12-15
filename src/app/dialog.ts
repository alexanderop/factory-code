import { restoreDraftFocus } from "./picker.ts";
import { projectPanel } from "../features/projects/management.ts";
import { Evaluations } from "../features/evaluations/view.ts";
import { modelPicker } from "../features/models/picker.ts";
import {
  isSettingsPage,
  providerDetail,
  settingsNav,
} from "../features/settings/navigation.ts";
import { projectPicker, repositoryPicker } from "../features/projects/view.ts";
import { quickGit } from "../features/git/quick.ts";
import { promptPanel } from "../features/composer/tools.ts";
import { connectedPanel } from "../features/settings/connected.ts";
import { dailyPanel } from "../features/settings/daily.ts";
import {
  goalNotice,
  goalPanel,
  changeGoalPanel,
} from "../features/threads/goals.ts";
import { accountSettings } from "../features/settings/accounts.ts";
import { delegationPanel } from "../features/threads/delegation.ts";
import { sessionPanel } from "../features/context/sessions.ts";
import { rewindDialog } from "../features/threads/rewind.ts";
import {
  permissionReview,
  permissionsDialog,
} from "../features/permissions/view.ts";
import { actionDialog } from "../features/actions/view.ts";
import { effortPicker } from "../features/models/reasoning.ts";
import { appearancePanel, themeEditor } from "../features/appearance/view.ts";
import { usagePanel } from "../features/usage/view.ts";
import { activitySettings } from "../features/activity/view.ts";
import { draftMenu } from "../features/drafts/view.ts";
import {
  freshButton,
  branchDialog,
  findingsDialog,
} from "../features/threads/forks.ts";
import { moveControls } from "../features/threads/ordering.ts";
import { canAsk } from "../../shared/sideChats.ts";
import {
  sideList,
  sideConfirm,
  deleteSideDialog,
} from "../features/sideChats/view.ts";
import { moveButton, movePanel } from "../features/threads/relocation.ts";
import {
  readActions,
  notificationSettings,
} from "../features/notifications/view.ts";
import { groupPanel, groupPicker } from "../features/threads/groupView.ts";
import {
  snoozePanel,
  threadSettings,
  triageControls,
} from "../features/threads/triage.ts";
import { watchConfirmation } from "../features/pulls/watch.ts";
import { linkedItems } from "../features/pulls/linked.ts";
import { findThreads } from "../features/threads/search.ts";
import { localThread } from "../../shared/linkedPulls.ts";
import { pullDialog } from "../features/pulls/dialog.ts";
import { Struct } from "effect";
import { options } from "../features/git/state.ts";
import { modelSettings } from "../features/models/view.ts";
import { previewContext, accessNote } from "../features/context/view.ts";
import { attachmentDialog } from "../features/attachments/view.ts";
import { linkDialog } from "../features/threads/LinkDialog.ts";
import { editQueued, stashPanel } from "../features/threads/Prompts.ts";
import { ExternalReader } from "../features/files/preview.ts";
import { FileRequest } from "../../shared/files.ts";
import { publicationDialog } from "../features/git/publish.ts";
import { ThreadList } from "../features/threads/ThreadList.ts";
import { Select } from "../components/Select.ts";
import {
  Button,
  Icon,
  NavigationItem,
  Switch,
  Property,
  Actions,
} from "../components/controls.ts";
import {
  TextInput,
  CloseButton,
  type H,
  focus,
  active,
  statusLabel,
} from "./ui.ts";
import { addHtml } from "../features/threads/preview.ts";
import { keyboard, palette } from "../features/shortcuts/view.ts";
import { formatKey } from "../features/shortcuts/shortcuts.ts";
import { defaultsPanel } from "../features/settings/defaults.ts";
import {
  Msg,
  projectOf,
  studioTarget,
  selected,
  send,
  set,
  type Model,
} from "./model.ts";
import { environments, transferPanel } from "../features/environments/view.ts";
import { cloudConfirmation } from "../features/cloud/view.ts";
import {
  Action,
  scratchId,
  workspaces,
  providerName,
  label,
  ungrouped,
} from "../../shared/contracts.ts";

export function dialog(h: H, m: Model) {
  const r = selected(m),
    p = projectOf(m),
    f =
      m.section.endsWith("Studio") &&
      (m.modal === "Workers" || m.modal === "Factory YAML")
        ? studioTarget(m).factory
        : (r?.factory ?? p?.factory),
    scope = r ?? p,
    defaults = m.data.defaults,
    modal = m.modal === "Thread actions" ? "Thread options" : m.modal;

  const evaluating = modal === "Evaluations" || modal === "Add to benchmark";

  const primary = (text: string, action: Msg) =>
    Button(h, {
      label: text,
      onClick: action,
      variant: "primary",
      disabled: m.busy || !m.online,
    });

  if (modal === "Choose models") return modelPicker(h, m);
  const settings = isSettingsPage(modal);

  const picker = [
    "Command palette",
    "New thread in",
    "Add project",
    "New repository",
    "Clone repository",
  ].includes(modal);

  const matches =
    modal === "Search" || modal === "Run history" ? findThreads(m) : [];

  const org = r?.organization ?? ungrouped;
  const scratch = p.id === scratchId;

  const folderAction =
    !r?.sideChat &&
    p.folder &&
    (!scratch || (r && !r.archived)) &&
    Button(h, {
      label: scratch ? "Turn into project" : "Initialize Git",
      variant: "plain",
      icon: scratch ? "FolderPlus" : "GitBranch",
      disabled: m.busy || !m.online || !!(r && active(r)),
      onClick: set("modal", scratch ? "Turn into project" : "Initialize Git"),
    });

  const organize = (organization: typeof org) =>
    send(Action.cases.Organize.make({ id: m.thread, organization }));

  const rename = () =>
    h.form
      .class("thread-rename")
      .on(
        "submit",
        send(Action.cases.Rename.make({ id: m.thread, title: m.title })),
        { preventDefault: true },
      )
      .children(
        TextInput(h, "title", "Thread title", m.title).onMount(focus({})),
        h.button
          .attrs({
            type: "submit",
            "aria-label": "Save name",
            title: "Save name",
          })
          .class("icon-only")
          .disabled(!m.title.trim() || m.busy || !m.online)
          .children(Icon(h, "Check", 16)),
        CloseButton(h),
      );

  const managed = m.data.projects.find((item) => item.id === m.managedProject);

  const scoped = managed
    ? { ...m, project: managed.id, thread: "", runner: "local" }
    : m;

  function body() {
    switch (modal) {
      case "Project actions":
      case "Edit action":
      case "Import actions":
      case "Delete action":
        return actionDialog(h, m);
      case "Fork context":
        return r && findingsDialog(h, m, r);
      case "Subagents":
        return r && delegationPanel(h, m, r);
      case "Side chats":
        return r && sideList(h, m, r);
      case "New side question":
      case "Send side message":
        return r && sideConfirm(h, m, r);
      case "Delete side chat":
        return r && deleteSideDialog(h, m, r);
      case "Edit from here":
        return r && rewindDialog(h, m, r);
      case "Start related thread":
        return r && branchDialog(h, m, r);
      case "Move to project":
      case "Change project folder":
      case "Choose folder":
      case "Continue without project":
        return r && movePanel(h, m, r);
      case "Delete scratch thread":
        return (
          r &&
          scratch &&
          r.archived &&
          h.div(
            h.p(
              "Permanently delete the conversation, its side chats and queued messages for “" +
                r.title +
                "”? You cannot undo this. Its folder and files stay on disk.",
            ),
            Property(h, "Retained folder", r.cwd),
            Actions(h).children(
              Button(h, { label: "Cancel", onClick: Msg.Close() }),
              Button(h, {
                label: "Delete conversation",
                className: "danger",
                disabled: m.busy || !m.online,
                onClick: send(
                  Action.cases.DeleteScratch.make({
                    id: r.id,
                    archive: r.sidebarVersion ?? "",
                    version: r.updated,
                  }),
                ),
              }),
            ),
          )
        );
      case "Turn into project":
        return (
          r &&
          scratch &&
          h.div(
            Property(h, "Folder", r.cwd),
            h.p(
              "Keep all conversations sharing this folder and their files in place. The folder becomes a project. An existing Git repository will be recognized.",
            ),
            Actions(h).children(
              Button(h, { label: "Cancel", onClick: Msg.Close() }),
              primary(
                "Create project here",
                send(Action.cases.Promote.make({ id: r.id })),
              ),
            ),
          )
        );
      case "Initialize Git":
        return (
          !scratch &&
          p.folder &&
          h.div(
            Property(h, "Folder", p.path),
            h.p(
              "Create a Git repository on main with an empty first commit. Your files stay unstaged. If this folder already has a repository, Factory Code will connect it.",
            ),
            h.p(
              "Existing threads keep using this folder. New threads use worktrees based on the latest commit. Commit the files you want to share first.",
            ),
            Actions(h).children(
              Button(h, { label: "Cancel", onClick: Msg.Close() }),
              primary(
                "Connect Git",
                send(Action.cases.InitializeGit.make({ project: p.id })),
              ),
            ),
          )
        );
      case "Review URL":
      case "Stack pull request":
      case "Enable auto-merge":
      case "Disable auto-merge":
      case "Join merge queue":
      case "Leave merge queue":
      case "Work on PR":
      case "Draft line comment":
      case "Submit review":
      case "Request reviewers":
      case "Merge pull request":
      case "Discard review":
        return pullDialog(h, m);
      case "Pick reasoning":
        return effortPicker(h, m);
      case "Permissions":
        return permissionsDialog(h, m);
      case "Models":
        return modelSettings(h, scoped);
      case "Accounts and tools":
        return accountSettings(h);
      case "Providers":
        return h.div(
          NavigationItem(h, {
            label: "Accounts and tools",
            detail: "Sign in, switch accounts, manage secrets and MCP servers",
            icon: "Settings2",
            onClick: set("modal", "Accounts and tools"),
          }),
          NavigationItem(h, {
            label: "Models",
            detail: "Manage custom IDs, display names and project defaults",
            icon: "ListOrdered",
            onClick: set("modal", "Models"),
          }),
          ["codex", "claude-code"].map((s) =>
            Property(
              h,
              providerName(s),
              m.data.providers.includes(s) ? "CLI detected" : "Not installed",
            ),
          ),
          Actions(h).children(
            Button(h, {
              label: "Back to settings",
              onClick: set("modal", "Settings"),
            }),
          ),
        );
      case "Thread goal":
        return goalPanel(h, m, r);
      case "Change goal":
        return r && changeGoalPanel(h, m, r);
      case "Conversation context":
      case "Compact context":
        return r && sessionPanel(h, m, r);
      case "Context":
        return previewContext(h, m);
      case "Queue attachment":
      case "Attachment":
        return attachmentDialog(h, m);
      case "Share link":
      case "Open prompt link":
      case "Review prompt link":
        return linkDialog(h, m);
      case "Queue with thread access":
        return h.div(
          accessNote(h, m, m.draft),
          permissionReview(h, m),
          h.div.class("actions").children(
            Button(h, { label: "Cancel", onClick: Msg.Close() }),
            Button(h, {
              label: "Allow and queue",
              variant: "primary",
              disabled: m.busy,
              onClick: Msg.Enqueue({ mode: "Queue" }),
            }),
          ),
        );
      case "Edit queued message":
        return editQueued(h, m);
      case "Prompt stash":
        return stashPanel(h, m);
      case "Cite reply":
      case "Review comment":
        return h.div(
          modal !== "Cite reply" && h.code(m.reviewLocation),
          h.pre.class("review-source").children(m.reviewSource),
          h.textarea
            .class("input tw:w-full tw:p-[10px]")
            .attrs({
              "aria-label":
                modal === "Cite reply" ? "Citation comment" : "Review comment",
              placeholder:
                modal === "Cite reply"
                  ? "Add an optional comment…"
                  : "What should the agent change?",
              rows: "4",
            })
            .onMount(focus({}))
            .value(m.comment)
            .on("input", (e) => set("comment", e.value)),
          Actions(h).children(
            Button(h, { label: "Cancel", onClick: Msg.Close() }),
            Button(h, {
              label: "Add to message",
              variant: "primary",
              onClick: Msg.AddComment(),
              disabled: modal !== "Cite reply" && !m.comment.trim(),
            }),
          ),
        );
      case "External file":
        return ExternalReader(h, { key: m.thread, props: { path: m.path } });
      case "Create file":
      case "Move file": {
        const move = m.modal === "Move file";
        const path = m.path.trim();

        const doc = m.documents.find(
          (d) => d.id === m.thread && d.path === m.openPath,
        );

        const request = move
          ? FileRequest.cases.Move.make({
              path: m.openPath,
              destination: path,
              revision: doc?.revision ?? "",
            })
          : FileRequest.cases.Create.make({ path, revision: "new" });

        return h.div(
          move && h.code(m.openPath),
          h.p(
            "Enter a path relative to the workspace. Missing folders will be created.",
          ),
          TextInput(h, "path", "Workspace path", m.path),
          Actions(h).children(
            Button(h, { label: "Cancel", onClick: Msg.Close() }),
            Button(h, {
              label: move ? "Move" : "Create",
              variant: "primary",
              disabled:
                m.busy ||
                !m.online ||
                !path ||
                m.paths.includes(path) ||
                path.endsWith("/"),
              onClick: send(Action.cases.Files.make({ id: m.thread, request })),
            }),
          ),
        );
      }

      case "Pull PR updates":
      case "Update PR branch":
      case "Publish repository":
      case "Pull changes":
      case "Push branch":
      case "Open pull request":
        return publicationDialog(h, m);
      case "Run on":
      case "Environments":
      case "Add environment":
      case "Manage environment":
      case "Disconnect environment":
      case "Confirm remote run":
      case "GitHub setup":
        return environments(h, m);
      case "Design with agent": {
        const global = m.scope === "global";

        const target = global
          ? defaults.factory
          : p.inherited
            ? p.localFactory
            : p.factory;

        const blocked =
          !m.online ||
          m.busy ||
          !m.idea.trim() ||
          !m.data.providers.includes(m.designer) ||
          !!p.problem;

        return h.div.class("designer").children(
          h.label.class("field").children(
            "Target",
            Select(h, {
              key: "design-target",
              props: {
                label: "Factory target",
                value: m.scope,
                options: [
                  { value: "project", label: "Project · " + p.name },
                  { value: "global", label: "Global factory" },
                ],
              },
              onEmit: { Changed: ({ value }) => set("scope", value) },
            }),
          ),
          Property(
            h,
            target ? "Update" : "Create",
            target?.path ?? "factory/factory.yaml",
          ),
          h.label.class("field").children(
            "Agent",
            Select(h, {
              key: "design-agent",
              props: {
                label: "Design agent",
                value: m.designer,
                options: ["codex", "claude-code"].map((value) => ({
                  value,
                  label: providerName(value),
                  disabled: !m.data.providers.includes(value),
                })),
              },
              onEmit: { Changed: ({ value }) => set("designer", value) },
            }),
          ),
          h.label.class("field").children(
            "What should the factory do?",
            h.textarea
              .attrs({
                rows: "4",
                "aria-label": "Factory brief",
                placeholder:
                  "Plan the fix, ask for my approval, implement it and run regression tests.",
              })
              .onMount(focus({}))
              .value(m.idea)
              .on("input", (e) => set("idea", e.value)),
          ),
          h.p(
            global
              ? "Only save a global change if it should apply to every project using this factory."
              : "New factories include the starter workers. You can edit the proposal before saving.",
          ),
          h.p
            .class("muted")
            .children(
              "Starts a separate design thread in a new worktree for " +
                p.name +
                ". The agent sees the saved definition and instructions. Your provider may charge for usage. No stages run and the proposal stays unsaved until you review it.",
            ),
          !m.data.providers.length &&
            h.p
              .class("error")
              .children(
                "Install Codex or Claude Code to design with an agent.",
              ),
          p.problem && h.p.class("error").children(p.problem),
          Actions(h).children(
            Button(h, { label: "Cancel", onClick: Msg.Close() }),
            Button(h, {
              label: "Start design",
              onClick: send(
                Action.cases.Start.make({
                  project: p.id,
                  design: global ? "global" : "project",
                  prompt: m.idea,
                  provider:
                    m.designer === "claude-code" ? "claude-code" : "codex",
                  revision: p.revision,
                  from: "",
                  model: "",
                }),
              ),
              icon: "ArrowUp",
              variant: "primary",
              disabled: blocked,
            }),
          ),
        );
      }

      case "Keyboard shortcuts":
        return keyboard(h, m);
      case "Command palette":
        return m.path ? projectPicker(h, m) : palette(h, m);
      case "Add HTML":
        return addHtml(h, m);
      case "Filter threads":
        return h.div(
          Button(h, {
            label: "Arrange threads",
            icon: "ListOrdered",
            variant: "plain",
            className: "filter-option",
            onClick: Msg.ArrangeMode(),
          }),
          h.h4("Show"),
          [
            "Threads",
            "Pinned",
            "Active",
            ...(m.layout.working && !m.layout.projects ? ["Working"] : []),
            "Snoozed",
            "Settled",
            "Inbox",
            "Unread",
            "Approvals",
            "Archived",
          ].map((filter) =>
            Button(h, {
              label: filter,
              onClick: Msg.Filter({ filter, project: m.projectFilter }),
              icon: filter === m.filter ? "Check" : "Circle",
              variant: "plain",
              className: "filter-option",
            }),
          ),
          h.h4("Project"),
          [{ id: "", name: "All projects" }, ...workspaces(m.data)].map(
            (item) =>
              Button(h, {
                label: item.name,
                onClick: Msg.Filter({ filter: m.filter, project: item.id }),
                icon: item.id === m.projectFilter ? "Check" : "Folder",
                variant: "plain",
                className: "filter-option",
              }),
          ),
        );
      case "Run history":
        return h.div(
          TextInput(h, "query", "Filter history", m.query).onMount(focus({})),
          !matches.length && h.p("No matching runs."),
          matches.map((run) =>
            h.button
              .key(run.id)
              .class("history-row")
              .on("click", Msg.Select({ id: run.id }))
              .children(
                h.span
                  .class("truncate")
                  .children(
                    h.strong(run.title),
                    h.small(
                      (workspaces(m.data).find(
                        (project) => project.id === run.project,
                      )?.name ?? "") +
                        " · " +
                        (run.cloud
                          ? "GitHub Actions"
                          : (run.remote?.name ?? providerName(run.provider))) +
                        " · " +
                        new Date(run.created).toLocaleString(),
                    ),
                  ),
                h.span.class("badge", run.status).children(statusLabel(run)),
              ),
          ),
        );
      case "Search":
        return h.div(
          TextInput(h, "query", "Search threads and messages", m.query).onMount(
            focus({}),
          ),
          h.div
            .class("matches")
            .children(
              matches.length
                ? ThreadList(h, m, matches, "search")
                : h.p("No matching threads."),
            ),
        );
      case "New repository":
      case "Clone repository":
        return repositoryPicker(h, m);
      case "New thread in":
      case "Add project":
        return projectPicker(h, m);
      case "Confirm GitHub Actions":
        return m.cloudPlan && cloudConfirmation(h, m, m.cloudPlan);
      case "Review goal":
        return h.div(
          goalNotice(h, m),
          h.pre.class("branch-quote scroll").children(m.draft),
          Property(h, "Provider", providerName(m.provider)),
          permissionReview(h, m),
          accessNote(h, m, m.draft),
          Actions(h).children(
            Button(h, { label: "Cancel", onClick: Msg.Close() }),
            primary("Start goal", Msg.Submit({ background: false })),
          ),
        );
      case "Workers":
        return h.div(
          f?.workers.map((w) =>
            h.div
              .class("worker")
              .children(
                h.div
                  .class("line")
                  .children(
                    Icon(h, "Box"),
                    h.strong(label(w.id)),
                    h.small(w.role),
                  ),
                h.p(w.body),
                h.code(
                  providerName(w.provider) + " · " + (w.model || "default"),
                ),
              ),
          ),
        );
      case "Factory YAML":
        return h.div(
          h.code(f?.path ?? ""),
          h.pre.class("source").children(f?.source ?? ""),
        );
      case "Choose editor":
        return h.div(
          m.editors.map((editor) =>
            Button(h, {
              label: "Open in " + editor,
              icon: "CodeXml",
              variant: "plain",
              onClick: Msg.Native({
                id: r?.id ?? p.id,
                terminal: false,
                editor,
              }),
            }),
          ),
        );
      case "Switch branch":
      case "Commit":
        return r && quickGit(h, m, r);
      case "Workspace":
        return h.div(
          !r?.remote &&
            !r?.cloud &&
            m.data.machine &&
            Property(h, "Computer", m.data.machine),
          Property(
            h,
            scratch ? (r ? "Scratch folder" : "Scratch folders") : "Project",
            scratch && r ? r.cwd : p.path,
          ),
          folderAction,
          !scratch &&
            Button(h, {
              label: "Project settings",
              variant: "plain",
              icon: "Settings2",
              onClick: Msg.ManageProject({ id: p.id, page: "Projects" }),
            }),
          !scratch &&
            Button(h, {
              label: "Project actions",
              variant: "plain",
              icon: "Play",
              onClick: Msg.OpenActions({ project: p.id }),
            }),
          r && freshButton(h, r),
          Button(h, {
            label: "Project model settings",
            variant: "plain",
            icon: "Settings2",
            onClick: set("modal", "Models"),
          }),
          !p.folder && Property(h, "Branch", r?.branch ?? p.branch),
          r?.remote &&
            Property(
              h,
              "Remote runner",
              r.remote.name + " · " + r.remote.project,
            ),
          r?.cloud && Property(h, "GitHub Actions", r.cloud.repo),
          r &&
            (!r.inPlace || (!scratch && r.cwd !== p.path)) &&
            !r.cloud &&
            !r.remote &&
            Property(h, r.inPlace ? "Thread folder" : "Worktree", r.cwd),
          r &&
            !r.folder &&
            !r.cloud &&
            !r.remote &&
            Property(h, "Base", r.base),
          r && Property(h, "Run", r.id),
          Property(
            h,
            "Factory",
            f?.path
              ? (f.builtIn
                  ? "Built-in · "
                  : scope.inherited
                    ? "Global · "
                    : "Project · ") + f.path
              : "None",
          ),
          Property(
            h,
            "CLAUDE.md",
            scope.instructionSource || "None added by Factory Code",
          ),
          !p.folder &&
            Button(h, {
              label: "Project factory",
              onClick: Msg.EditLocal(),
              icon: "Workflow",
              variant: "plain",
            }),
          Button(h, {
            label: "Global defaults",
            onClick: set("modal", "Global defaults"),
            icon: "Settings2",
            variant: "plain",
          }),
          m.desktop &&
            (!scratch || !!r) &&
            Actions(h).children(
              Button(h, {
                label: "Open folder",
                onClick: Msg.Native({
                  id: r?.cloud || r?.remote ? p.id : (r?.id ?? p.id),
                  terminal: false,
                }),
                icon: "Folder",
              }),
              m.mac &&
                Button(h, {
                  label: "Open Terminal",
                  onClick: Msg.Native({
                    id: r?.cloud || r?.remote ? p.id : (r?.id ?? p.id),
                    terminal: true,
                  }),
                  icon: "Terminal",
                }),
            ),
          h.p(
            r?.remote
              ? "Files are on the runner. Folder controls open your local project."
              : r?.cloud
                ? "This run uses the repository on GitHub. Folder controls open your local project."
                : p.folder
                  ? "This folder stays on disk. Git controls become available after you connect a repository."
                  : r?.inPlace
                    ? "This thread edits the project folder directly."
                    : "Worktrees remain on disk. Inspect, commit or discard their changes with Git.",
          ),
          !p.folder &&
            Button(h, {
              label: "Refresh project",
              onClick: send(Action.cases.Refresh.make({ id: p.id })),
              icon: "RefreshCw",
            }),
          !scratch &&
            Button(h, {
              label: "Remove project",
              onClick: Msg.ManageProject({ id: p.id, page: "Remove project" }),
              icon: "Trash2",
              className: "danger",
            }),
        );
      case "Projects":
      case "Project menu":
      case "Reassign folder":
      case "Remove project":
        return projectPanel(h, m, managed);
      case "Watch pull request":
        return watchConfirmation(h, m);
      case "Linked items":
        return linkedItems(h, m);
      case "Threads":
        return threadSettings(h, scoped);
      case "Snooze":
        return r && snoozePanel(h, m, r);
      case "Group actions":
      case "Snooze selection":
      case "Organize threads":
        return groupPanel(h, m);
      case "Draft options":
        return draftMenu(h, m);
      case "Thread options":
        if (r?.sideChat)
          return h.div(
            rename(),
            Actions(h).children(
              Button(h, {
                label: "Delete side chat",
                icon: "Trash2",
                disabled: m.busy || active(r),
                onClick: set("modal", "Delete side chat"),
              }),
            ),
          );

        return (
          r &&
          h.div(
            rename(),
            canAsk(r) &&
              !r.design &&
              Button(h, {
                label: "Subagents",
                variant: "plain",
                icon: "Users",
                onClick: set("modal", "Subagents"),
              }),
            canAsk(r) &&
              Button(h, {
                label: "Side chats",
                icon: "MessageSquare",
                variant: "plain",
                onClick: set("modal", "Side chats"),
              }),
            Button(h, {
              label: "Find in thread",
              variant: "plain",
              icon: "Search",
              onClick: Msg.Shortcut({ command: "findThread" }),
            }),
            r.status === "completed" &&
              r.base &&
              !r.cloud &&
              !r.remote &&
              !p.folder &&
              Button(h, {
                label: "Add to benchmark",
                icon: "FlaskConical",
                variant: "plain",
                onClick: set("modal", "Add to benchmark"),
              }),
            freshButton(h, r),
            moveButton(h, r),
            !r.missing && folderAction,
            scratch &&
              r.archived &&
              Button(h, {
                label: "Delete scratch thread",
                icon: "Trash2",
                className: "danger",
                onClick: set("modal", "Delete scratch thread"),
              }),
            localThread(r) &&
              Button(h, {
                label: "Linked items",
                icon: "GitPullRequest",
                variant: "plain",
                onClick: set("modal", "Linked items"),
              }),
            Button(h, {
              label: "Copy thread link",
              icon: "Link2",
              variant: "plain",
              onClick: Msg.CopyLink({ kind: "thread", text: "" }),
            }),
            h.div.class("line").children(
              TextInput(h, "group", "Thread group", m.group, "Group name"),
              Button(h, {
                label: m.group.trim() ? "Save group" : "Remove group",
                onClick: organize({ ...org, group: m.group }),
                disabled: m.busy || m.group.trim() === org.group,
              }),
            ),
            !r.archived && groupPicker(h, m),
            readActions(h, m, [r], false),
            !r.archived && moveControls(h, m, r),
            !r.archived && triageControls(h, m, r),
            Actions(h).children(
              Button(h, {
                label: org.pinned ? "Unpin thread" : "Pin thread",
                icon: "Pin",
                disabled: m.busy,
                onClick: organize({
                  ...org,
                  pinned: !org.pinned,
                  settled: false,
                }),
              }),
              Button(h, {
                label: org.settled ? "Reopen thread" : "Settle thread",
                icon: "CircleCheck",
                disabled: m.busy || active(r),
                onClick: organize({
                  ...org,
                  settled: !org.settled,
                  pinned: false,
                }),
              }),
            ),
            Actions(h).children(
              Button(h, {
                label: r.archived ? "Restore" : "Archive",
                onClick: send(
                  Action.cases.Archive.make({
                    id: r.id,
                    value: !r.archived,
                  }),
                ),
                icon: "Archive",
                disabled: active(r),
              }),
            ),
          )
        );
      case "Global defaults":
        return defaultsPanel(h, m);
      case "Chat":
        return h.div(
          activitySettings(h, m),
          h.div.class("apart").children(
            h.strong("Open side chats in main view"),
            Switch(h, {
              label: "Open side chats in main view",
              checked: !!m.layout.sideMain,
              disabled: false,
              onToggle: () =>
                Msg.Layout({
                  layout: { ...m.layout, sideMain: !m.layout.sideMain },
                }),
            }),
          ),
          h.p(
            "Use /side or /btw in a local thread to ask a separate question. On narrow screens side chats always open in the main view.",
          ),
          h.div.class("apart").children(
            h.strong("Rich text composer"),
            Switch(h, {
              label: "Rich text composer",
              checked: m.richText,
              disabled: false,
              onToggle: () => Msg.ToggleRichText(),
            }),
          ),
          h.p(
            "Style Markdown as you type. Move the cursor into formatted text to see its markers. Your agent receives the original Markdown.",
          ),
          h.p(
            "Shift + Enter continues lists and quotes. Use Tab or Shift + Tab to change nesting. In a code block, Enter keeps indentation. Press Escape before Tab to move focus.",
          ),
          h.p(
            "Turn this off for a plain text box without automatic formatting or selection wrapping.",
          ),
          Actions(h).children(
            Button(h, {
              label: "Back to settings",
              onClick: set("modal", "Settings"),
            }),
          ),
        );
      case "Diffs & pull requests":
        return h.div(
          ...Struct.keys(options).map((key) =>
            h.div.class("apart").children(
              h.strong(options[key]),
              Switch(h, {
                label: options[key],
                checked: m.diffs[key] ?? true,
                disabled: false,
                onToggle: () =>
                  Msg.SetDiffs({
                    options: { ...m.diffs, [key]: !(m.diffs[key] ?? true) },
                  }),
              }),
            ),
          ),
          Actions(h).children(
            Button(h, {
              label: "Back to settings",
              onClick: set("modal", "Settings"),
            }),
          ),
        );
      case "Notifications":
        return notificationSettings(h, m);
      case "Appearance":
        return appearancePanel(h, m);
      case "Theme editor":
        return themeEditor(h, m);
      case "Prompt tools":
        return promptPanel(h, m, r);
      case "Worktrees":
      case "Maintenance":
      case "Automations":
        return dailyPanel(h, m);
      case "Connected workspaces":
        return connectedPanel(h, m);
      case "Settings":
        return h.div(
          h.h4("Workspace"),
          Property(h, "Storage", m.data.database),
          Property(
            h,
            "Connection",
            m.online ? "Local · connected" : "Disconnected",
          ),
          h.h4("Agent availability"),
          ["codex", "claude-code"].map((s) =>
            Property(
              h,
              providerName(s),
              m.data.providers.includes(s) ? "CLI detected" : "Not installed",
            ),
          ),
          h.p(
            "Agents use your existing CLI login. Restart Factory Code after installing a provider.",
          ),
          h.h4("Shortcuts"),
          Property(h, "Keyboard shortcuts", formatKey(m.mac, m.keys.keys)),
          Property(h, "Command palette", formatKey(m.mac, m.keys.palette)),
        );
      default:
        return h.p("");
    }
  }

  const draftPermissions = modal === "Permissions" && !m.thread;

  const content = () => {
    const panel = h.div
      .key(modal)
      .class("scroll dialog-body")
      .children(
        body(),
        m.error && !m.recording && h.p.class("error").children(m.error),
      );

    return [
      "Permissions",
      "Pick reasoning",
      "Prompt tools",
      "Prompt stash",
    ].includes(modal)
      ? panel.onMount(restoreDraftFocus({}))
      : panel;
  };

  return h.div.class("backdrop").children(
    h.button
      .class("dismiss")
      .attr("aria-label", "Dismiss")
      .on("click", Msg.Close()),
    h.div
      .class(
        "dialog",
        picker && "project-dialog",
        modal === "Theme editor" && "appearance-dialog",
        (modal === "Usage" || evaluating) && "usage-dialog",
        settings && "settings-dialog",
        modal === "Thread options" && "thread-options",
        draftPermissions && "permission-picker",
        m.modal === "Thread actions" && "from-title",
        [
          "Attachment",
          "Queue attachment",
          "Global defaults",
          "Add HTML",
        ].includes(modal) && "global-dialog",
      )
      .attr("role", "dialog")
      .attrs({ "aria-modal": "true", "aria-label": modal })
      .children(
        !picker &&
          !settings &&
          modal !== "Thread options" &&
          !evaluating &&
          modal !== "Usage" &&
          h.div
            .class("apart")
            .children(
              h.h3(draftPermissions ? "Permissions for this thread" : modal),
              CloseButton(h),
            ),
        transferPanel(h, m),
        evaluating
          ? Evaluations(h, {
              key: p?.id ?? "empty",
              props: {
                project: p?.id ?? "",
                name: p?.name ?? "No project",
                draft: m.edits.find((d) => d.id === p?.id)?.source ?? "",
                capture: modal === "Add to benchmark",
                title: r?.title ?? "",
                prompt:
                  r?.entries.find((e) => e.kind === "request")?.text ?? "",
                base: r?.base ?? "",
              },
              onEmit: {
                Close: () => Msg.Close(),
                Open: ({ id }) => Msg.Select({ id }),
                Improve: ({ idea }) => Msg.Design({ scope: "project", idea }),
              },
            })
          : modal === "Usage"
            ? usagePanel(h, m)
            : settings
              ? h.div.class("settings-layout").children(
                  settingsNav(h, m),
                  h.div.class("settings-main").children(
                    h.header.class("settings-header").children(
                      h.h3("Settings"),
                      Icon(h, "ChevronRight", 14),
                      providerDetail(modal) &&
                        h.button
                          .attrs({
                            type: "button",
                            "aria-label": "Back to providers",
                          })
                          .on("click", set("modal", "Providers"))
                          .children("Providers"),
                      providerDetail(modal) && Icon(h, "ChevronRight", 14),
                      h.span
                        .class("truncate")
                        .children(modal === "Settings" ? "General" : modal),
                      CloseButton(h),
                    ),
                    content(),
                  ),
                )
              : content(),
      ),
  );
}
