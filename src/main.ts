import { designForm, setupBrief } from "./setup.ts";
import { Component, Subscription } from "@effect/ui";
import { BrowserHost, Html } from "@effect/ui/html";
import { Effect, Layer, Schema } from "effect";
import {
  Msg,
  Model,
  Native,
  Request,
  choose,
  fresh,
  live,
  initial,
  projectOf,
  studioTarget,
  defaultsForm,
  selected,
  modeFor,
  usesDirect,
  environmentOf,
  githubAvailable,
} from "./model.ts";
import { localFactoryReady, projectFactory } from "./contracts.ts";
import { execute, edit } from "./commands.ts";
import { rebind } from "./shortcuts.ts";
import { view } from "./view.ts";
import "./style.css";
import "./studio.css";

const Workspace = Html.component({
  name: "FactoryCode",
  restore: false,
  model: Model,
  props: Schema.Struct({}),
  message: Msg,
})
  .make({
    init: () => initial,
    subscriptions: () => [Subscription.make("state", live)],
    update: {
      Live: ($, { state }) => {
        const m = { ...$.model, data: state, online: true, loaded: true };
        if (!$.model.loaded) {
          const thread = state.runs.find((r) => !r.archived);
          return thread
            ? choose(m, thread.id)
            : fresh(m, state.projects[0]?.id ?? "");
        }
        if (
          !m.thread &&
          m.runner === "local" &&
          projectOf(m) &&
          (!projectOf($.model) ||
            localFactoryReady(projectOf(m)) !==
              localFactoryReady(projectOf($.model)))
        )
          return { ...m, ...modeFor(m, localFactoryReady(projectOf(m))) };
        return m;
      },
      Native: ($, { id, terminal }) => $.run(Native.make({ id, terminal })),
      Lost: ($) => $.evolve({ online: false }),
      Set: ($, { key, value }) => ({
        ...$.model,
        [key]: value,

        ...(key === "editStage"
          ? { insertFrom: "", studioTab: "Stages", error: "" }
          : {}),
        ...(key === "recording" ? { error: "" } : {}),
        ...(key === "modal"
          ? {
              error: "",
              query: "",
              title:
                value === "Add HTML" ? "" : (selected($.model)?.title ?? ""),
              recording: "",
              path: "",
            }
          : {}),
        ...(key === "modal" && value === "Global defaults"
          ? defaultsForm($.model.data.defaults)
          : {}),
        ...(key === "section" ? { detail: "" } : {}),
      }),
      Close: ($) =>
        $.model.recording
          ? $.evolve({ recording: "", error: "" })
          : $.evolve({
              modal: "",
              cloudPlan: null,
              remotePlan: null,
              error: "",
              detail: "",
              query: "",
              expanded: "",
            }),
      Target: ($, { id }) => {
        const m = $.model,
          p = projectOf(m);
        const caps = m.data.environments.find((e) => e.id === id)?.capabilities[
          p.id
        ];
        const factory =
          id === "local"
            ? localFactoryReady(p)
            : !!projectFactory(p) && (caps?.factoryReady ?? true);
        return {
          ...m,
          runner: id,
          ...modeFor(m, factory, caps?.agents),
          modal: "",
          error: "",
          cloudPlan: null,
          remotePlan: null,
        };
      },
      Workflow: ($, { value }) => ({
        ...$.model,
        ...modeFor(
          $.model,
          value === "factory",
          environmentOf($.model)?.capabilities[projectOf($.model).id]?.agents,
        ),
        error: "",
      }),
      Configure: ($, { id }) => {
        const m = $.model,
          p = projectOf(m),
          env = m.data.environments.find((e) => e.id === id);
        return $.evolve({
          modal: env ? "Manage environment" : "Add environment",
          envId: id,
          envName: env?.name ?? "",
          envUrl: env?.url ?? "",
          envToken: env?.tokenKey ?? "",
          envAlias: env?.projects[p.id] ?? p.name,
          error: "",
        });
      },
      Provider: ($, { provider }) => $.evolve({ provider, model: "" }),
      Toggle: ($, { key }) => ({ ...$.model, [key]: !$.model[key] }),
      Filter: ($, { project, filter }) =>
        $.evolve({ modal: "", projectFilter: project, filter }),
      Mode: ($, { mode }) => $.evolve({ globalMode: mode }),
      ToggleInstructions: ($) =>
        $.evolve({ globalEnabled: !$.model.globalEnabled }),
      Edit: ($) => edit($.model),
      EditLocal: ($) => edit($.model, "project"),
      EditGlobal: ($) => edit($.model, "global"),
      Design: ($, { scope }) => $.evolve(designForm($.model, scope)),
      Trace: ($, { trail }) =>
        $.evolve({ trail, studioTab: "Routes", insertFrom: "" }),
      Insert: ($, { from }) =>
        $.evolve({ insertFrom: from, insertName: "", error: "" }),
      OpenProposal: ($, { proposal }) => {
        const m = edit($.model, proposal.scope),
          p = studioTarget(m);
        if (!p.factory || p.revision !== proposal.revision)
          return $.evolve({
            error:
              "The factory has changed since this proposal. Ask the agent to inspect it again.",
          });
        const draft = m.edits.find((e) => e.id === p.id);
        if (draft && draft.source !== proposal.source)
          return $.evolve({
            error:
              "There is an unsaved draft in Studio. Save or reset it before opening this proposal.",
          });
        return {
          ...m,
          edits: draft
            ? m.edits
            : [
                ...m.edits,
                {
                  id: p.id,
                  revision: p.revision,
                  source: proposal.source,
                  original: p.revision === "new" ? "" : p.factory.source,
                },
              ],
        };
      },
      Shortcut: ($, { command }) => execute($.model, command),
      ResetKeys: ($) => rebind($.model, ""),
      Key: ($, { chord }) => {
        const m = $.model;
        if (m.recording) return rebind(m, chord);
        const command =
          Object.keys(m.keys).find((id) => m.keys[id] === chord) ?? chord;
        if (
          m.modal &&
          !(m.modal === "Command palette" && command === "palette")
        )
          return m;
        return execute(m, command);
      },
      ChangeSource: ($, { source, stage }) => {
        const m = $.model,
          p = studioTarget(m);
        if (!p.factory || m.busy) return m;
        const base = m.edits.find((e) => e.id === p.id) ?? {
          id: p.id,
          revision: p.revision,
          original: p.revision === "new" ? "" : p.factory.source,
        };
        const others = m.edits.filter((e) => e.id !== p.id);
        return $.evolve({
          trail: [],
          editStage: stage ?? m.editStage,
          insertFrom: "",
          studioTab: m.studioTab === "Saved" ? "Stages" : m.studioTab,
          edits:
            base.revision !== "new" && source === base.original
              ? others
              : [...others, { ...base, source }],
          error: "",
        });
      },
      ResetSource: ($) =>
        $.evolve({
          trail: [],
          edits: $.model.edits.filter((e) => e.id !== studioTarget($.model).id),
          studioTab: "Stages",
          insertFrom: "",
          error: "",
        }),
      Select: ($, { id }) => choose($.model, id),
      New: ($, { id, github }) => ({
        ...fresh($.model, id),
        runner: github ? "github" : "local",
      }),
      Submit: ($) => {
        const m = $.model,
          p = projectOf(m),
          r = selected(m);
        if (!p || !m.draft.trim() || m.busy) return m;
        if (!r && m.runner === "local") {
          const brief = setupBrief(m.draft);
          if (brief !== undefined)
            return $.evolve(designForm(m, "project", brief));
        }
        if (!r && m.runner !== "local" && m.runner !== "github") {
          if (!environmentOf(m))
            return $.evolve({ error: "Choose an available environment." });
          return $.evolve({ busy: true, error: "" }).run(
            Request.make({
              action: {
                _tag: "CheckRunner",
                environment: m.runner,
                project: p.id,
                prompt: m.draft,
                provider: m.provider,
                model: m.model.trim(),
                direct: usesDirect(m),
              },
            }),
          );
        }
        if (!r && m.runner === "github" && !githubAvailable(p))
          return $.evolve({
            error: "GitHub Actions is unavailable. Choose a new environment.",
          });
        if (!r && m.runner === "github" && p.actionsRepo) {
          return $.evolve({ busy: true, error: "" }).run(
            Request.make({
              action: {
                _tag: "CheckCloud",
                project: p.id,
                repo: p.actionsRepo,
                prompt: m.draft,
              },
            }),
          );
        }
        if (m.modal !== "Confirm run")
          return $.evolve({ modal: "Confirm run", error: "" });
        return $.evolve({ busy: true, error: "" }).run(
          Request.make({
            action: {
              _tag: "Start",
              project: p.id,
              revision: p.revision,
              from: r?.id ?? "",
              direct: usesDirect(m),
              provider: m.provider,
              model: m.model.trim(),
              prompt: m.draft,
            },
          }),
        );
      },
      Send: ($, { action }) =>
        $.model.busy
          ? $.model
          : $.evolve({ busy: true, error: "" }).run(Request.make({ action })),
      Done: ($, { id, action, defaults, plan, remotePlan }) => {
        if (action._tag === "RefreshRunner")
          return $.evolve({ busy: false, error: "" });
        if (
          action._tag === "ConnectRunner" ||
          action._tag === "BindRunner" ||
          action._tag === "DeleteRunner"
        ) {
          const m = $.model,
            p = projectOf(m);
          const reset =
            m.runner !== "local" &&
            m.runner !== "github" &&
            (action._tag === "DeleteRunner" || action._tag === "BindRunner");
          return $.evolve({
            busy: false,
            error: "",
            modal: "Environments",
            ...(reset
              ? { runner: "local", ...modeFor(m, localFactoryReady(p)) }
              : {}),
          });
        }
        if (action._tag === "CheckRunner") {
          const m = $.model;
          if (
            m.project !== id ||
            m.thread ||
            m.runner !== action.environment ||
            m.draft !== action.prompt ||
            m.modal
          )
            return $.evolve({ busy: false });
          return $.evolve({
            busy: false,
            remotePlan,
            modal: "Confirm remote run",
            error: "",
          });
        }
        if (action._tag === "StartRunner") {
          if (
            $.model.remotePlan?.token !== action.token ||
            $.model.modal !== "Confirm remote run"
          )
            return $.evolve({ busy: false });
          return choose(
            {
              ...$.model,
              modal: "",
              busy: false,
              draft: "",
              error: "",
              filter: "Threads",
            },
            id,
          );
        }
        if (action._tag === "RefreshCloud")
          return $.evolve({ busy: false, error: "" });
        if (action._tag === "CheckCloud") {
          if (
            $.model.project !== id ||
            $.model.thread ||
            $.model.draft !== action.prompt ||
            $.model.runner !== "github"
          )
            return $.evolve({ busy: false });
          return $.evolve({
            busy: false,
            cloudPlan: plan,
            modal: "Confirm GitHub Actions",
            error: "",
          });
        }
        const m = { ...$.model, modal: "", busy: false, error: "", note: "" };
        if (action._tag === "AttachHtml")
          return {
            ...m,
            section: "Activity",
            html: "",
            expanded: "",
            codeIndex: "",
          };
        if (action._tag === "CreateGlobal")
          return {
            ...m,
            defaultsRevision: defaults.revision,
            modal: "Global defaults",
          };
        if (action._tag === "ReloadDefaults")
          return { ...m, ...defaultsForm(defaults), modal: "Global defaults" };
        if (action._tag === "FactoryEdit") {
          if (action.save)
            return {
              ...m,
              edits: m.edits.filter((e) => e.id !== id),
              studioTab: "Saved",
            };
          return { ...m, studioTab: "Review" };
        }
        if (action._tag === "Remove")
          return fresh(
            {
              ...m,
              edits: m.edits.filter((e) => e.id !== action.id),
              projectFilter: "",
            },
            "",
          );
        if (action._tag === "StartCloud") {
          if (
            $.model.cloudPlan?.token !== action.token ||
            $.model.modal !== "Confirm GitHub Actions"
          )
            return $.evolve({ busy: false });
          return choose({ ...m, draft: "", filter: "Threads" }, id);
        }
        if (action._tag === "Start")
          return choose(
            { ...m, draft: action.design ? m.draft : "", filter: "Threads" },
            id,
          );
        if (action._tag === "Add" || action._tag === "Archive")
          return fresh(m, id || m.project);
        return m;
      },
      Error: ($, { message }) =>
        $.evolve({
          error: message,
          busy: false,
          ...($.model.modal === "Confirm GitHub Actions" ||
          $.model.modal === "Confirm remote run"
            ? { modal: "", cloudPlan: null, remotePlan: null }
            : {}),
        }),
    },
    view,
  })
  .pipe(Component.provide(Layer.merge(Request.layer, Native.layer)));

Layer.launch(
  BrowserHost.mount(Workspace, {}, document.getElementById("app")!),
).pipe(Effect.runFork);
