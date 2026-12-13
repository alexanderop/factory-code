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
} from "./model.ts";
import { execute, edit } from "./commands.ts";
import { rebind } from "./shortcuts.ts";
import { view } from "./view.ts";
import "./style.css";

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
        if (!$.model.loaded)
          return choose(m, state.runs.find((r) => !r.archived)?.id ?? "");
        if (
          (m.section === "Studio" &&
            (projectOf(m).inherited || !projectOf(m).factory)) ||
          (m.section === "Global Studio" && !state.defaults.factory)
        )
          m.section = "Activity";
        if (
          !m.thread &&
          !!projectOf(m)?.factory !== !!projectOf($.model)?.factory
        )
          return { ...m, provider: fresh(m, m.project).provider, model: "" };
        return m;
      },
      Native: ($, { id, terminal }) => $.run(Native.make({ id, terminal })),
      Lost: ($) => $.evolve({ online: false }),
      Set: ($, { key, value }) => ({
        ...$.model,
        [key]: value,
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
              error: "",
              detail: "",
              query: "",
              expanded: "",
            }),
      Provider: ($, { provider }) => $.evolve({ provider, model: "" }),
      Toggle: ($, { key }) => ({ ...$.model, [key]: !$.model[key] }),
      Filter: ($, { project, filter }) =>
        $.evolve({ modal: "", projectFilter: project, filter }),
      Mode: ($, { mode }) => $.evolve({ globalMode: mode }),
      ToggleInstructions: ($) =>
        $.evolve({ globalEnabled: !$.model.globalEnabled }),
      Edit: ($) => edit($.model),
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
      ChangeSource: ($, { source }) => {
        const m = $.model,
          p = studioTarget(m);
        if (!p.factory || m.busy) return m;
        const base = m.edits.find((e) => e.id === p.id) ?? {
          id: p.id,
          revision: p.revision,
          original: p.factory.source,
        };
        const others = m.edits.filter((e) => e.id !== p.id);
        return $.evolve({
          studioTab: m.studioTab === "Saved" ? "Stages" : m.studioTab,
          edits:
            source === base.original
              ? others
              : [...others, { ...base, source }],
          error: "",
        });
      },
      ResetSource: ($) =>
        $.evolve({
          edits: $.model.edits.filter((e) => e.id !== studioTarget($.model).id),
          studioTab: "Stages",
          error: "",
        }),
      Select: ($, { id }) => choose($.model, id),
      New: ($, { id }) => fresh($.model, id),
      Submit: ($) => {
        const m = $.model,
          p = projectOf(m),
          r = selected(m);
        if (!p || !m.draft.trim() || m.busy) return m;
        if (m.modal !== "Confirm run")
          return $.evolve({ modal: "Confirm run", error: "" });
        return $.evolve({ busy: true, error: "" }).run(
          Request.make({
            action: {
              _tag: "Start",
              project: p.id,
              revision: p.revision,
              from: r?.id ?? "",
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
      Done: ($, { id, action, defaults }) => {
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
        if (action._tag === "Start")
          return choose({ ...m, draft: "", filter: "Threads" }, id);
        if (action._tag === "Add" || action._tag === "Archive")
          return fresh(m, id || m.project);
        return m;
      },
      Error: ($, { message }) => $.evolve({ error: message, busy: false }),
    },
    view,
  })
  .pipe(Component.provide(Layer.merge(Request.layer, Native.layer)));

Layer.launch(
  BrowserHost.mount(Workspace, {}, document.getElementById("app")!),
).pipe(Effect.runFork);
