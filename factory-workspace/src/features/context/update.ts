import { commands, skillTarget, openCommand } from "./commands.ts";
import { selected } from "../../app/model.ts";
import { Workspace } from "../../app/definition.ts";
import { LookupContext } from "../../app/ports.ts";
import { owner } from "../attachments/update.ts";
import { initialContext } from "./state.ts";
import { suggestions } from "./choices.ts";

export const contextUpdates = {
  OpenCommand: Workspace.update("OpenCommand", ($, { value }) => {
    const m = $.model;
    const trigger = m.context.trigger;

    if (
      !trigger ||
      m.modal ||
      trigger.owner !== owner(m) ||
      !m.draft.startsWith(trigger.raw, trigger.from) ||
      !commands(m, trigger, false).some(
        (item) => item.open && item.value === value,
      )
    )
      return m;

    const draft =
      m.draft.slice(0, trigger.from) +
      m.draft.slice(trigger.from + trigger.raw.length);

    return openCommand(m, value, draft);
  }),
  FindContext: Workspace.update("FindContext", ($, { trigger }) => {
    const m = $.model;

    if (!trigger)
      return m.context.trigger ? $.evolve({ context: initialContext }) : m;

    if (trigger.owner !== owner(m, m.modal === "Edit queued message")) return m;

    const source = /^[$/]/.test(trigger.raw)
      ? "skills"
      : trigger.raw.startsWith("#")
        ? "pulls"
        : "files";

    if (source !== "skills" && (selected(m)?.remote || m.runner !== "local"))
      return $.evolve({ context: initialContext });
    const target = source === "skills" ? skillTarget(m, trigger) : undefined;

    if (source === "skills" && !target)
      return $.evolve({
        context: {
          ...initialContext,
          trigger,
          result: { paths: [], pulls: [], text: "" },
        },
      });

    if (
      m.context.trigger?.owner === trigger.owner &&
      m.context.query?.source === source &&
      m.context.query.target?.provider === target?.provider &&
      m.context.query.target?.environment === target?.environment
    )
      return $.evolve({ context: { ...m.context, trigger, index: null } });

    const lookup = {
      project: m.project,
      thread: m.thread,
      source,
      path: "",
    } as const;

    const query = target ? { ...lookup, target } : lookup;

    return $.evolve({ context: { ...initialContext, trigger, query } }).run(
      LookupContext.make(query),
    );
  }),
  MoveContext: Workspace.update("MoveContext", ($, { index }) =>
    $.evolve({ context: { ...$.model.context, index } }),
  ),
  InspectContext: Workspace.update("InspectContext", ($, { ref }) => {
    const m = $.model;

    const query =
      ref.kind === "file"
        ? {
            project: m.project,
            thread: m.thread,
            source: "read" as const,
            path: ref.value,
          }
        : null;

    const next = $.evolve({
      modal: "Context",
      context: {
        ...initialContext,
        inspected: ref,
        query,
        returnModal: m.modal,
      },
    });

    return query ? next.run(LookupContext.make(query)) : next;
  }),
  ContextReceived: Workspace.update(
    "ContextReceived",
    ($, { query, result, error }) => {
      const { context } = $.model;
      const active = context.query;

      if (
        !active ||
        query.project !== active.project ||
        query.thread !== active.thread ||
        query.source !== active.source ||
        query.target?.provider !== active.target?.provider ||
        query.target?.environment !== active.target?.environment ||
        query.path !== active.path
      )
        return $.model;

      const { trigger, index } = context;
      const next = { ...context, result, error };

      // Only pin a choice after keyboard navigation. Otherwise let the best
      // match become active when files or skills finish loading.
      if (trigger && index !== null) {
        const selected = suggestions($.model, trigger)[index]?.value;
        const rows = suggestions({ ...$.model, context: next }, trigger);
        const position = rows.findIndex((item) => item.value === selected);
        next.index = position < 0 ? null : position;
      }

      return $.evolve({ context: next });
    },
  ),
};
