import { threadMode } from "../features/permissions/state.ts";
import {
  projectUpdates,
  setupPreview,
  actionPreview,
} from "../features/actions/update.ts";
import { terminalUpdates } from "../features/terminal/update.ts";
import { layoutOf, activeGroup } from "../features/terminal/layout.ts";
import { currentPreview } from "../../shared/streaming.ts";
import { documentKind } from "../../shared/documents.ts";
import { defaultPreview, besideFiles } from "../features/viewer/state.ts";
import { CopyText } from "./ports.ts";
import { appearanceUpdates } from "../features/appearance/update.ts";
import { Predicate } from "effect";
import {
  importPrices,
  changePrices,
  periods,
  tabs,
} from "../features/usage/state.ts";
import { announcement, closedFind } from "../features/activity/state.ts";
import { sideUpdates, deleted } from "../features/sideChats/update.ts";
import { draftUpdates } from "../features/drafts/update.ts";
import { openDraft } from "../features/drafts/sessions.ts";
import { draftAddress } from "./model.ts";
import { alertUpdates } from "../features/notifications/update.ts";
import { SidebarChange } from "../../shared/sidebar.ts";
import { groupUpdates } from "../features/threads/groupUpdate.ts";
import { presetTime } from "../../shared/triage.ts";
import { pullUpdates } from "../features/pulls/update.ts";
import { GitRequest } from "../../shared/git.ts";
import { resetReview } from "../features/git/state.ts";
import { modelTarget } from "../features/models/catalog.ts";
import { DiscoverModels, ConnectCommand, SaveOutbox } from "./ports.ts";
import { pick, setEffort } from "../features/models/catalog.ts";
import { referenceText } from "../../shared/context.ts";
import { contextUpdates } from "../features/context/update.ts";
import { initialContext } from "../features/context/state.ts";
import { questionUpdates } from "../features/questions/update.ts";
import { questionState } from "../features/questions/state.ts";
import { attachmentUpdates } from "../features/attachments/update.ts";
import { openLink } from "../features/threads/links.ts";
import { composerUpdates } from "../features/threads/composerUpdate.ts";
import { browserUpdates } from "../features/browser/update.ts";
import { Workspace } from "./definition.ts";
import {
  DesktopWindow,
  Request,
  SteerRequest,
  CancelTransfer,
  Native,
  SaveDiffs,
  SaveRichText,
  SavePrices,
  SaveActivity,
} from "./ports.ts";
import {
  threadForm,
  dropScratchHistory,
  choose,
  fresh,
  projectOf,
  defaultsForm,
  selected,
  modeFor,
} from "./model.ts";
import { FileRequest } from "../../shared/files.ts";
import {
  Action,
  hasProjectFactory,
  promptLimit,
} from "../../shared/contracts.ts";
import { actionResult } from "./actionResult.ts";
import { shortcutUpdates } from "../features/shortcuts/update.ts";
import { studioUpdates } from "../features/studio/update.ts";
import { threadUpdates } from "../features/threads/update.ts";
import { environmentUpdates } from "../features/environments/update.ts";

export const update = Workspace.update({
  ...appearanceUpdates,
  MarkdownRaw: ($, { scope }) => $.evolve({ markdownRaw: scope }),
  FilePreview: ($, { scope }) =>
    $.evolve({ filePreview: scope, reviewSelection: null }),
  Viewer: ($, { viewer }) =>
    viewer.scope.startsWith("attachment-")
      ? $.evolve({ attachmentViewer: viewer })
      : $.evolve({ viewer }),
  CopyText: ($, { key, text }) =>
    $.evolve({ copiedText: "" }).run(CopyText.make({ key, text })),
  CopiedText: ($, { key, error }) =>
    $.evolve({ copiedText: key, ...(error ? { error } : undefined) }),
  ...draftUpdates,
  ...sideUpdates,
  ...contextUpdates,
  ...pullUpdates,
  ...questionUpdates,
  ...attachmentUpdates,
  ...composerUpdates,
  ...browserUpdates,
  ...shortcutUpdates,
  ...studioUpdates,
  ...threadUpdates,
  ...alertUpdates,
  ...groupUpdates,
  ...environmentUpdates,
  TransferProgress: ($, { items }) => $.evolve({ runnerTransfers: items }),
  CancelTransfer: ($, { token }) =>
    $.evolve({}).run(CancelTransfer.make({ token })),
  CancelResult: ($, { error }) => (error ? $.evolve({ error }) : $.model),
  StreamReply: ($, { frame }) => {
    if (
      !currentPreview(
        $.model.data.runs.find((r) => r.id === frame.id),
        frame,
      )
    )
      return $.model;
    const streaming = { ...$.model.streaming };

    if (frame.text || frame.context) streaming[frame.id] = frame;
    else delete streaming[frame.id];

    return $.evolve({ streaming });
  },
  Live: ($, { state, stored }) => {
    const m = {
      ...$.model,
      data: state,
      ...questionState($.model, state),
      streaming: Object.fromEntries(
        Object.entries($.model.streaming).filter(([id, frame]) =>
          currentPreview(
            state.runs.find((r) => r.id === id),
            frame,
          ),
        ),
      ),
      online: true,
      loaded: true,
      snapshot: $.model.snapshot + 1,
    };

    const previous = selected($.model);
    const current = selected(m);

    if (
      !m.busy &&
      m.modal === "Confirm run" &&
      threadMode(m) !== threadMode($.model)
    )
      return {
        ...m,
        modal: "",
        error: "Permissions changed. Review the current mode before sending.",
      };
    const status = announcement(previous, current, m.activity.speech);

    if (status) m.announce = status;
    else if (previous?.id !== current?.id) m.announce = "";

    if (previous?.sideChat && !current) {
      const parent = state.runs.find((r) => r.id === previous.sideChat?.parent);

      if (parent)
        return deleted(
          choose({ ...m, draft: "", attachments: [] }, parent.id),
          previous.id,
        );
    }

    if (
      m.sideId &&
      $.model.data.runs.some((r) => r.id === m.sideId) &&
      !state.runs.some((r) => r.id === m.sideId && !r.archived)
    )
      m.sideId = "";

    if (previous && !current && previous.project === state.scratch?.id)
      return dropScratchHistory(m, previous.id);

    if (
      current &&
      previous &&
      current.workspaceVersion !== previous.workspaceVersion
    )
      return choose(
        {
          ...m,
          projectFilter: "",
          documents: m.documents.filter(
            (d) => d.id !== current.id || d.text !== d.draft,
          ),
        },
        current.id,
      );

    if (current?.missing && !previous?.missing) {
      m.shell = false;
      m.section = "Activity";
    }

    if (current && previous && current.project !== previous.project) {
      m.project = current.project;
      m.projectFilter = "";
    }

    if (
      previous?.status === "running" &&
      current?.status === "completed" &&
      current.diff &&
      m.section === "Activity" &&
      !m.draft &&
      !m.modal &&
      !m.sideId &&
      m.diffs.automatic
    ) {
      m.section = "Changes";
      m.gitTab = "Recorded";
    }

    if ((current?.origin || current?.sideChat) && !previous) {
      m.provider = current.provider;
      m.model = current.model;
      m.effort = current.effort ?? "";
    }

    if (current?.status !== "waiting") m.followUp = false;

    if (
      previous &&
      current &&
      m.provider === previous.provider &&
      m.model === previous.model &&
      m.effort === (previous.effort ?? "")
    ) {
      m.provider = current.provider;
      m.model = current.model;
      m.effort = current.effort ?? "";
    }

    if (!$.model.loaded) {
      if (m.draftDatabase !== state.database) {
        m.drafts = {};
        m.questionDrafts = {};
      }

      m.drafts = { ...m.drafts, ...stored };
      const focus = m.drafts[m.draftFocus] ? m.draftFocus : "";

      const newDraft = draftAddress(focus);

      const thread =
        state.runs.find((r) => !r.archived && r.id === focus) ??
        state.runs.find((r) => !r.sideChat && !r.archived);

      const loaded = newDraft
        ? openDraft(m, focus)
        : thread
          ? choose(m, thread.id)
          : fresh(m, state.projects[0]?.id ?? "");

      return m.incoming ? openLink(loaded, m.incoming) : loaded;
    }

    if (
      !m.thread &&
      m.runner === "local" &&
      projectOf(m) &&
      (!projectOf($.model) ||
        hasProjectFactory(projectOf(m)) !==
          hasProjectFactory(projectOf($.model)) ||
        (!!projectOf(m).factory?.sketchcastRunner &&
          !projectOf($.model).factory?.sketchcastRunner))
    )
      return { ...m, ...modeFor(m, hasProjectFactory(projectOf(m))) };

    return m;
  },
  Discover: ($, { refresh }) =>
    $.model.discovering
      ? $.model
      : $.evolve({ discovering: true, discoveryError: "" }).run(
          DiscoverModels.make({
            refresh,
            environment: modelTarget($.model).environment,
            project: modelTarget($.model).project,
          }),
        ),
  Discovered: ($, { result, error }) =>
    $.evolve({
      discovery: result ?? $.model.discovery,
      discovering: false,
      discoveryError: error,
    }),
  Reasoning: ($, { choice, effort }) => {
    const next = setEffort($.model, choice, effort);

    return next.modal === "Pick reasoning" ? { ...next, modal: "" } : next;
  },
  PickModel: ($, { choice, multiple }) => pick($.model, choice, multiple),
  ModelForm: ($, { provider, model, name }) =>
    $.evolve({
      modelProvider: provider,
      modelId: model,
      modelLabel: name,
      error: "",
    }),
  ToggleRichText: ($) =>
    $.run(SaveRichText.make({ enabled: !$.model.richText })),
  RichTextChanged: ($, { enabled, error }) =>
    $.evolve({ richText: enabled, error }),
  Editors: ($, { items, preferred }) =>
    $.evolve({
      editors: items.includes(preferred)
        ? [preferred, ...items.filter((x) => x !== preferred)]
        : items,
      modal: $.model.modal === "Choose editor" ? "" : $.model.modal,
    }),
  Native: ($, message) => $.run(Native.make(message)),
  Lost: ($) => $.evolve({ online: false, streaming: {}, runnerTransfers: [] }),
  Connect: ($, { request }) =>
    $.evolve({ reportBusy: true, report: [], error: "" }).run(
      ConnectCommand.make({ request }),
    ),
  Reported: ($, { rows, error }) =>
    $.evolve({ reportBusy: false, report: rows, error }),
  StageOffline: ($, { item }) =>
    $.model.reportBusy
      ? $.model
      : $.evolve({ reportBusy: true, error: "" }).run(
          SaveOutbox.make({ item, operation: "stage" }),
        ),
  FlushItem: ($, { item, discard }) =>
    $.model.reportBusy
      ? $.model
      : $.evolve({ reportBusy: true, error: "" }).run(
          SaveOutbox.make({ item, operation: discard ? "discard" : "send" }),
        ),
  SyncOutbox: ($, { items }) => $.evolve({ outbox: items }),
  OutboxSaved: ($, { items, error }) =>
    $.evolve({
      reportBusy: false,
      outbox: items,
      error,
      dailyForm: error
        ? $.model.dailyForm
        : { ...$.model.dailyForm, message: "" },
    }),
  DesktopWindow: ($, { kind }) =>
    $.evolve({ error: "" }).run(
      DesktopWindow.make({ kind, id: $.model.thread }),
    ),
  DailyForm: ($, { values }) => $.evolve({ dailyForm: values }),
  Set: ($, { key, value }) => {
    const next = { ...$.model, [key]: value };

    switch (key) {
      case "model":
        return { ...next, effort: "", comparisons: [] };
      case "draft":
        return { ...next, recall: -1 };
      case "editStage":
        return { ...next, insertFrom: "", studioTab: "Stages", error: "" };
      case "recording":
        return { ...next, error: "" };
      case "diffQuery":
        return { ...next, diffIndex: 0 };
      case "diffTool":
      case "gitTab":
        return { ...next, diffIndex: 0, reviewSelection: null };
      case "openPath":
        return { ...next, reviewSelection: null };
      case "section":
        return {
          ...next,
          activityFind: closedFind,
          ...resetReview,
          detail: "",
        };
      case "modal": {
        const modal = {
          ...next,
          context: initialContext,
          linkText: "",
          modelFilter: "",
          error: "",
          query: "",
          pullBase: $.model.pullBase || projectOf($.model)?.branch || "",
          threadForm: threadForm($.model.data.threadSettings),
          sleepTime: "",
          sleepDuration: "",
          group: selected($.model)?.organization?.group ?? "",
          title: value === "Add HTML" ? "" : (selected($.model)?.title ?? ""),
          recording: "",
          dailyForm:
            value === "Prompt tools"
              ? { plan: selected($.model)?.planText ?? "" }
              : {},
          publicationKind: "Private",
          delegateTask: "",
          delegateModel: "",
          delegateAgent: $.model.data.providers.includes($.model.provider)
            ? $.model.provider
            : ($.model.data.providers.find(
                (p) => p === "codex" || p === "claude-code",
              ) ?? ""),
          delegateMode: selected($.model)?.folder ? "shared" : "isolated",
          path:
            new Map([
              ["Move file", $.model.openPath],
              ["Create file", $.model.folder],
              [
                "Pull changes",
                $.model.git?.upstream || $.model.git?.branch || "",
              ],
            ]).get(value) ?? "",
        };

        if (
          (value === "Choose models" || value === "Models") &&
          $.model.online
        ) {
          const { environment, project } = modelTarget($.model);

          if (environment !== "github")
            return $.evolve({
              ...modal,
              discovering: true,
              discoveryError: "",
            }).run(
              DiscoverModels.make({ environment, project, refresh: true }),
            );
        }

        return value === "Global defaults"
          ? { ...modal, ...defaultsForm($.model.data.defaults) }
          : modal;
      }

      default:
        return next;
    }
  },
  Close: ($) =>
    $.model.modal === "Theme editor"
      ? $.evolve({ modal: "Appearance", themeEditor: null, error: "" })
      : !$.model.modal &&
          $.model.activityFind.open &&
          $.model.section === "Activity"
        ? $.evolve({ activityFind: closedFind })
        : $.model.modal === "Context"
          ? $.evolve({
              modal: $.model.context.returnModal,
              context: initialContext,
            })
          : $.model.viewing
            ? $.evolve({
                viewing: null,
                fileContent: null,
                modal:
                  $.model.queueItem && $.model.modal === "Queue attachment"
                    ? "Edit queued message"
                    : "",
              })
            : $.model.recording
              ? $.evolve({ recording: "", error: "" })
              : $.evolve({
                  modal: "",
                  marked: [],
                  heading: "",
                  anchor: "",
                  incoming: "",
                  linkText: "",
                  cloudPlan: null,
                  remotePlan: null,
                  error: "",
                  detail: "",
                  query: "",
                  expanded: "",
                }),
  QuickGit: ($, { branches }) => {
    const m = $.model;
    const run = selected(m);

    if (!run || m.busy || !m.online || run.remote || run.cloud || run.folder)
      return m;

    const request = branches
      ? GitRequest.cases.Branches.make({})
      : GitRequest.cases.Status.make({});

    return $.evolve({
      modal: branches ? "Switch branch" : "Commit",
      query: "",
      git: null,
      busy: true,
      error: "",
    }).run(
      Request.make({ action: Action.cases.Git.make({ id: run.id, request }) }),
    );
  },
  ...terminalUpdates,
  ...projectUpdates,
  ShellVisit: ($, { id, url }) => {
    if (
      $.model.thread !== id ||
      selected($.model)?.remote ||
      selected($.model)?.cloud
    )
      return $.model;

    const open = actionPreview($.model, url);

    return $.evolve(open.model).run(open.request);
  },
  AddTerminal: ($) => {
    const m = $.model;

    const slot = layoutOf(m).active;
    const selection = m.panes[slot]?.selection;

    if (!selection?.trim()) return m;

    const source =
      "Terminal · Shell " +
      slot +
      "\n" +
      selection
        .trimEnd()
        .split(/\r?\n/)
        .map((line) => "> " + line)
        .join("\n");

    const draft = [m.draft, source].filter(Boolean).join("\n\n");

    if (selection.length > promptLimit || draft.length > promptLimit)
      return $.evolve({
        shellLarge: false,
        error:
          "Select less terminal output to keep the request within 120,000 characters.",
      });

    return $.evolve({
      section: "Activity",
      shellLarge: false,
      draft,
      recall: -1,
      error: "",
    });
  },
  Usage: ($, { usage }) => $.evolve({ modal: "Usage", usage, error: "" }),
  UsageKey: ($, { key }) => {
    const { usage, modal } = $.model;

    if (modal !== "Usage") return $.model;
    const tab = tabs[["t", "c", "l"].indexOf(key)];

    if (tab) return $.evolve({ usage: { ...usage, tab } });
    const days = periods[Number(key) - 1];

    return days
      ? $.evolve({ usage: { ...usage, days, thread: "", request: -1 } })
      : $.model;
  },
  Price: ($, { remove }) => {
    const { prices, usage } = $.model;
    const next = changePrices(prices, usage, remove);

    return Predicate.isString(next)
      ? $.evolve({ error: next })
      : $.evolve({
          prices: next,
          error: "",
          usage: { ...usage, edit: "" },
        }).run(SavePrices.make({ prices: next }));
  },
  ImportPrices: ($) => {
    try {
      const prices = importPrices($.model.prices, $.model.usage.catalog);

      return $.evolve({
        prices,
        usage: { ...$.model.usage, edit: "", catalog: "" },
        error: "",
      }).run(SavePrices.make({ prices }));
    } catch {
      return $.evolve({
        error:
          "Enter a JSON list of models and all four non-negative token prices.",
      });
    }
  },
  PricesSaved: ($, { prices, error }) => $.evolve({ prices, error }),
  ActivitySettings: ($, { settings }) =>
    $.evolve({ activity: settings, error: "" }).run(
      SaveActivity.make({ settings }),
    ),
  ActivitySaved: ($, { settings, error }) =>
    $.evolve({ activity: settings, error }),
  ActivityFind: ($, { find }) => $.evolve({ activityFind: find }),
  SetDiffs: ($, { options }) =>
    $.evolve({ diffs: options, reviewSelection: null, diffIndex: 0 }).run(
      SaveDiffs.make({ options }),
    ),
  DiffsSaved: ($, { error }) => (error ? $.evolve({ error }) : $.model),
  FindDiff: ($, { open }) => $.evolve(open ? { diffFind: true } : resetReview),
  StepDiff: ($, { index }) => $.evolve({ diffIndex: index }),
  ReviewSelection: ($, { selection }) =>
    $.evolve({ reviewSelection: selection }),
  JumpDone: ($, { path }) =>
    $.model.fileJump?.path === path ? $.evolve({ fileJump: null }) : $.model,
  OpenWorkingFile: ($, { path, location, terminal }) => {
    const m = $.model;

    if (m.busy || !m.thread) return m;

    if (
      terminal &&
      (!m.shell ||
        m.thread !== terminal.id ||
        !activeGroup(layoutOf(m)).slots.includes(terminal.slot) ||
        selected(m)?.cwd !== terminal.root)
    )
      return m;

    if (terminal && path.startsWith("/"))
      return $.evolve({ modal: "External file", path });
    const shellLarge = terminal ? false : m.shellLarge;

    const dirty = m.documents.some(
      (d) => d.id === m.thread && d.path === path && d.text !== d.draft,
    );

    const fileJump =
      location && !documentKind(path) ? { path, location } : null;

    if (dirty || documentKind(path))
      return $.evolve({
        ...resetReview,
        section: "Files",
        openPath: path,
        shellLarge,
        fileJump,
        filePreview: location ? "" : defaultPreview(m.thread, path),
      });

    return $.evolve({ busy: true, error: "", shellLarge, fileJump }).run(
      Request.make({
        action: Action.cases.Files.make({
          id: m.thread,
          request: FileRequest.cases.Read.make({ path }),
        }),
      }),
    );
  },
  ReviewLine: ($, { location, source }) =>
    $.evolve({
      modal: "Review comment",
      reviewSelection: null,
      reviewLocation: location,
      reviewSource: source,
      comment: "",
    }),
  AddComment: ($) => {
    const m = $.model;

    const quote = m.modal === "Cite reply";

    if (!quote && !m.comment.trim()) return m;

    const body =
      (quote ? "> " : "Review ") +
      m.reviewLocation +
      "\n> " +
      m.reviewSource.replaceAll("\n", "\n> ") +
      "\n" +
      m.comment.trim();

    const feedback = quote
      ? body
      : referenceText({ kind: "review", value: body });

    if (m.draft.length + feedback.length + (m.draft ? 2 : 0) > promptLimit)
      return $.evolve({
        error: "Shorten your selection or draft to fit 120,000 characters.",
      });

    return $.evolve({
      recall: -1,
      followUp: selected(m)?.status === "waiting",
      selection: null,
      draft: [m.draft, feedback].filter(Boolean).join("\n\n"),
      modal: "",
      comment: "",
      section: besideFiles(m) ? "Files" : "Activity",
    });
  },
  DiscardFile: ($, { id, path, revision }) =>
    $.evolve({
      documents: $.model.documents.filter(
        (d) => d.id !== id || d.path !== path || d.revision !== revision,
      ),
    }),
  EditFile: ($, { path, text }) =>
    $.evolve({
      documents: $.model.documents.map((d) =>
        d.id === $.model.thread && path === d.path ? { ...d, draft: text } : d,
      ),
    }),
  Mention: ($, { path }) =>
    $.evolve({
      recall: -1,
      section: besideFiles($.model) ? "Files" : "Activity",
      draft:
        [$.model.draft, referenceText({ kind: "file", value: path })]
          .filter(Boolean)
          .join(" ") + " ",
    }),
  Toggle: ($, { key }) =>
    key === "shellLarge"
      ? $.evolve({
          shellLarge: !$.model.shellLarge,
          shellFocus: $.model.shellFocus + 1,
        })
      : key === "panel" && $.model.preview.open
        ? $.evolve({
            panel: true,
            preview: { ...$.model.preview, open: false, recording: false },
          })
        : { ...$.model, [key]: !$.model[key] },
  Mode: ($, { mode }) => $.evolve({ globalMode: mode }),
  ToggleInstructions: ($) =>
    $.evolve({ globalEnabled: !$.model.globalEnabled }),
  DraftPermission: ($, { mode }) =>
    $.model.thread
      ? $.model
      : $.model.runner !== "local"
        ? $.evolve({ runnerPermission: mode, modal: "", error: "" })
        : $.evolve({ draftPermission: mode, modal: "", error: "" }),
  ThreadForm: ($, { form }) => $.evolve({ threadForm: form, error: "" }),
  Sleep: ($, { id, after, preset, targets }) => {
    if ($.model.busy) return $.model;
    const until = presetTime(preset, Date.now());

    if (!until)
      return $.evolve({
        error: "Enter a duration up to one year or a time tomorrow.",
      });

    return $.evolve({ busy: true, error: "" }).run(
      Request.make({
        action: targets
          ? Action.cases.Sidebar.make({
              targets,
              change: SidebarChange.cases.Snooze.make({ until }),
            })
          : Action.cases.Snooze.make({ id, until, after }),
      }),
    );
  },
  ListedFiles: ($, { id, paths, error }) => {
    if ($.model.listing !== id) return $.model;

    if ($.model.thread !== id) return $.evolve({ listing: "" });

    return error
      ? $.evolve({ listing: "", error })
      : $.evolve({ listing: "", paths });
  },
  Send: ($, { action }) => {
    if (Action.guards.Steer(action) || Action.guards.ReplyQuestion(action)) {
      if ($.model.busy || $.model.steeringPending[action.id] || !$.model.online)
        return $.model;

      return $.evolve({
        steeringPending: { ...$.model.steeringPending, [action.id]: true },
        error: "",
      }).run(SteerRequest.make({ action }));
    }

    // The index refresh is independent of the editor. Locking it here would
    // remount CodeMirror and discard focus, the current selection and undo.
    if (
      Action.guards.Files(action) &&
      FileRequest.guards.List(action.request)
    ) {
      if ($.model.listing === action.id) return $.model;

      return $.evolve({ listing: action.id, error: "" }).run(
        Request.make({ action }),
      );
    }

    return $.model.busy
      ? $.model
      : $.evolve({ busy: true, error: "" }).run(Request.make({ action }));
  },
  Done: ($, result) => {
    const next = actionResult($.model, result);

    if (
      !next.thread ||
      next.thread === $.model.thread ||
      next.thread !== result.id ||
      !(
        Action.guards.Start(result.action) ||
        Action.guards.PreparePull(result.action)
      )
    )
      return next;

    const open = setupPreview(next);

    return open ? $.evolve(open.model).run(open.request) : next;
  },
  Error: ($, { message }) => {
    const failure = { error: message, busy: false, fileJump: null };

    if (
      $.model.modal === "Confirm GitHub Actions" ||
      $.model.modal === "Confirm remote run"
    )
      return $.evolve({
        ...failure,
        modal: "",
        cloudPlan: null,
        remotePlan: null,
      });

    return $.evolve(failure);
  },
  Viewport: ($, { key, matches }) =>
    key === "narrow"
      ? $.evolve({ narrow: matches, side: matches ? false : $.model.side })
      : $.evolve({ compact: matches, panel: matches ? false : $.model.panel }),
});
