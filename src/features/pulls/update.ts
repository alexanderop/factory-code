import { currentSurface } from "../workspacePanel/state.ts";
import { PullAction, PullReply } from "../../../shared/pulls.ts";
import { resetReview } from "../git/state.ts";
import { Workspace } from "../../app/definition.ts";
import { localThread } from "../../../shared/linkedPulls.ts";
import { projectOf, selected } from "../../app/model.ts";
import { PullCommand, SavePulls } from "../../app/ports.ts";
import { amended, draftKey, initialPulls, type PullState } from "./state.ts";

export const pullUpdates = {
  PullMenu: Workspace.update("PullMenu", ($, { url, watch }) => {
    const run = selected($.model);

    if (
      !run ||
      !localThread(run) ||
      ($.model.modal && !(watch && $.model.modal === "Linked items"))
    )
      return $.model;

    return $.evolve({
      modal: watch ? "Watch pull request" : "Linked items",
      query: url,
      error: "",
    });
  }),
  PullEdit: Workspace.update("PullEdit", ($, { patch, modal }) =>
    $.evolve({
      reviewSelection: null,
      pulls: { ...$.model.pulls, ...patch },
      modal: modal ?? $.model.modal,
    }),
  ),
  ReviewURL: Workspace.update("ReviewURL", ($, { value }) => {
    const storage = { ...$.model.pullStorage, reviewURL: value };

    return $.evolve({ modal: "", pullStorage: storage }).run(
      SavePulls.make({ storage }),
    );
  }),
  PullView: Workspace.update("PullView", ($, { name, remove }) => {
    const { pulls, pullStorage } = $.model;
    const views = pullStorage.views.filter((v) => v.name !== name);

    if (!remove && name)
      views.push({
        name,
        filter: pulls.filter,
        sort: pulls.sort,
        query: pulls.query,
      });
    const storage = { ...pullStorage, views };

    return $.evolve({
      pullStorage: storage,
      pulls: {
        ...pulls,
        viewName: "",
        notice: remove ? "View deleted." : "View saved.",
      },
    }).run(SavePulls.make({ storage }));
  }),
  PullDraft: Workspace.update("PullDraft", ($, { draft }) => {
    const { pulls, pullStorage } = $.model;

    if (!pulls.item || pulls.loading) return $.model;

    const storage = amended(
      pullStorage,
      draftKey(pulls.repo, pulls.item.number),
      draft,
    );

    return $.evolve({
      pullStorage: storage,
      pulls: { ...pulls, note: null, edit: -1, notice: "" },
      modal: "",
    }).run(SavePulls.make({ storage }));
  }),
  PullStored: Workspace.update("PullStored", ($, { error }) =>
    error ? $.evolve({ error }) : $.model,
  ),
  Pulls: Workspace.update(
    "Pulls",
    ($, { action, repo, query, project: chosen, prompt }) => {
      const m = $.model;

      const inPanel = currentSurface(m) === "Pull requests";

      const active =
        (inPanel || m.section === "Pull requests") && m.pulls.project
          ? m.pulls.project
          : projectOf(m).id;

      const matches = m.data.projects.filter(
        (p) => p.githubRepo?.toLowerCase() === repo.toLowerCase(),
      );

      const project =
        chosen ??
        (matches.some((p) => p.id === active)
          ? active
          : (matches[0]?.id ?? active));

      if (
        m.pulls.loading ||
        (m.pulls.offline && !PullAction.isAnyOf(["List", "Load"])(action))
      )
        return m;
      const prior = m.pulls.project === project ? m.pulls : initialPulls;
      const listing = PullAction.guards.List(action);
      const loading = PullAction.guards.Load(action);

      const fresh =
        loading &&
        (prior.item?.number !== action.number || prior.repo !== repo);

      const pulls: PullState = {
        ...prior,
        loading: true,
        project,
        repo: repo || prior.repo,
        prompt:
          prompt ??
          (listing || fresh || (!inPanel && m.section !== "Pull requests")
            ? ""
            : prior.prompt),
        notice: "",
        error: "",
        query: query ?? prior.query,
        number: listing ? 0 : action.number,
        item: listing || fresh ? null : prior.item,
        tab: fresh ? "Overview" : prior.tab,
        changed: loading && !fresh && prior.changed,
        note: null,
        edit: -1,
        reviewers: fresh ? "" : prior.reviewers,
      };

      if (listing && action.page === 1) {
        return $.evolve({
          section: inPanel ? "Activity" : "Pull requests",
          ...resetReview,
          modal: "",
          pulls: {
            ...pulls,
            items: [],
            filter: action.filter,
            sort: action.sort,
            more: false,
            page: 0,
          },
        }).run(PullCommand.make({ action, project, repo }));
      }

      return $.evolve({
        section: inPanel ? "Activity" : "Pull requests",
        incoming: "",
        ...resetReview,
        modal: "",
        pulls,
      }).run(PullCommand.make({ action, project, repo }));
    },
  ),
  PullDone: Workspace.update("PullDone", ($, { request, reply, error }) => {
    const m = $.model;
    const { action, project } = request;
    const pulls = { ...m.pulls, loading: false, error };

    if (!reply) return $.evolve({ pulls });
    const { repo } = reply;
    const offline = !!error;

    if (PullReply.guards.Changed(reply))
      return $.evolve({ pulls: { ...pulls, repo, changed: true } });

    if (PullReply.guards.List(reply) && PullAction.guards.List(action)) {
      const items = new Map(pulls.items.map((p) => [p.number, p]));

      for (const p of reply.items) items.set(p.number, p);

      return $.evolve({
        pulls: {
          ...pulls,
          repo,
          offline,
          items: Array.from(items.values()),
          more: reply.more,
          page: action.page,
        },
      });
    }

    if (PullReply.guards.Detail(reply)) {
      const { item } = reply;

      return $.evolve({
        pulls: {
          ...pulls,
          repo,
          item,
          changed: false,
          offline,
          items: pulls.items.map((p) => (p.number === item.number ? item : p)),
        },
      });
    }

    if (!PullReply.guards.Saved(reply) || PullAction.guards.List(action))
      return $.evolve({ pulls });
    const notice = reply.message;

    if (PullAction.guards.Viewed(action) && pulls.item) {
      const item = {
        ...pulls.item,
        files: pulls.item.files.map((f) =>
          f.path === action.path
            ? {
                ...f,
                viewed: action.viewed
                  ? ("VIEWED" as const)
                  : ("UNVIEWED" as const),
              }
            : f,
        ),
      };

      return $.evolve({ pulls: { ...pulls, item, notice } });
    }

    const submitted = PullAction.guards.Review(action);

    const storage = submitted
      ? amended(m.pullStorage, draftKey(repo, action.number), null)
      : m.pullStorage;

    const dailyForm = { ...m.dailyForm };

    if (PullAction.guards.Conversation(action) && action.op === "reply") {
      const key = "reply:" + repo + ":" + action.number + ":" + action.thread;

      if (dailyForm[key] === action.body) delete dailyForm[key];
    }

    const next = $.evolve({
      dailyForm,
      pullStorage: storage,
      pulls: {
        ...pulls,
        loading: true,
        notice,
        tab:
          submitted || PullAction.guards.Conversation(action)
            ? "Discussion"
            : "Overview",
        reviewers: "",
      },
    });

    const reload = PullCommand.make({
      project,
      repo,
      action: PullAction.cases.Load.make({ number: action.number }),
    });

    return submitted
      ? next.run(SavePulls.make({ storage })).run(reload)
      : next.run(reload);
  }),
};
