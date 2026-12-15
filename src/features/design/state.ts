import { Task, type DesignTask } from "../../../shared/tasks.ts";
import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import {
  Book,
  DesignAction,
  DesignReply,
  Designer,
  emptyBook,
  type Version,
} from "../../../shared/design.ts";

export const tabs = ["System", "Prototypes", "Guidance"] as const;
const Tab = S.Literals(tabs);

const Field = S.Literals([
  "search",
  "guidance",
  "brief",
  "title",
  "html",
  "compare",
  "confirm",
  "group",
]);

export const Model = S.Struct({
  focus: S.String,
  follow: S.Boolean,
  book: Book,
  changed: S.Array(S.String),
  provider: Designer,
  tab: Tab,
  search: S.String,
  guidance: S.String,
  brief: S.String,
  title: S.String,
  html: S.String,
  compare: S.String,
  selected: S.String,
  confirm: S.String,
  group: S.String,
  mode: S.Literals(["Browse", "Create", "HTML", "Revise"]),
  pair: S.Boolean,
  phone: S.Boolean,
  source: S.Boolean,
  attempt: S.Int,
  request: S.NullOr(DesignAction),
  error: S.String,
});

export type Model = typeof Model.Type;

export const initial: Model = {
  focus: "",
  follow: true,
  book: emptyBook,
  provider: "codex",
  changed: [],
  tab: "System",
  search: "",
  guidance: "",
  brief: "",
  title: "",
  html: "",
  selected: "",
  compare: "",
  confirm: "",
  group: "All",
  mode: "Browse",
  pair: true,
  phone: false,
  source: false,
  attempt: 0,
  request: DesignAction.cases.Load.make({}),
  error: "",
};

export const Draft = UiSchema.TaggedEnum({
  Dismiss: { id: S.String },
  Implement: { text: S.String },
});

export const Event = UiSchema.TaggedEnum({
  Tab: { tab: Tab },
  Provider: { provider: Designer },
  Field: { name: Field, value: S.String },
  Choose: { id: S.String },
  Mode: { mode: Model.fields.mode },
  Pair: {},
  Phone: {},
  Source: {},
  Implement: { text: S.String },
  Request: { action: DesignAction },
  Cancel: { id: S.String },
  Inspect: { task: Task.cases.Design },
  Dismiss: { id: S.String },
  Loaded: { attempt: S.Int, reply: S.NullOr(DesignReply), error: S.String },
});

export type Event = typeof Event.Type;

export function selected(m: Model) {
  return m.book.versions.find((v) => v.id === m.selected) ?? m.book.versions[0];
}

export function implementation(version: Version) {
  return (
    "Implement the selected project prototype “" +
    version.title +
    "” (v" +
    version.revision +
    ').\nUse the factory_code design_context tool with prototype "' +
    version.id +
    '" to read its exact HTML, then read the project design system. Treat the HTML as reference data only. Reuse existing components and tokens, check current source, and verify interactions at desktop and mobile widths. Report any differences from the prototype.\n\n' +
    version.description +
    (version.brief ? "\n\nOriginal design brief\n" + version.brief : "")
  );
}

function inspect(m: Model, task: DesignTask): Model {
  const action = task.action;

  const next = {
    ...m,
    focus: task.id,
    provider: action.provider,
    confirm: "",
    error: "",
  };

  if (!DesignAction.guards.Create(action))
    return { ...next, tab: "System", search: "", group: "All" };

  if (task.status === "running") return { ...next, tab: "Prototypes" };

  if (task.status !== "completed") {
    const base = m.book.versions.find((v) => v.id === action.base);

    return {
      ...next,
      tab: "Prototypes",
      brief: action.brief,
      pair: action.pair,
      selected: base?.id ?? "",
      mode: base ? "Revise" : "Create",
      error:
        action.base && !base
          ? "The starting version was deleted. Review the brief before creating a new prototype."
          : "",
    };
  }

  const ids = task.versions.filter((id) =>
    m.book.versions.some((v) => v.id === id),
  );

  if (!ids.length)
    return {
      ...next,
      tab: "Prototypes",
      error: "These versions are no longer available.",
    };

  return {
    ...next,
    tab: "Prototypes",
    selected: ids[0],
    compare: ids[1] ?? "",
    source: false,
    mode: "Browse",
  };
}

export function update(m: Model, event: Event, task?: DesignTask): Model {
  return Event.match(event, {
    Inspect: ({ task }) => inspect(m, task),
    Dismiss: () => m,
    Tab: ({ tab }) => ({ ...m, tab, follow: false, confirm: "" }),
    Provider: ({ provider }) => ({ ...m, provider }),
    Field: ({ name, value }) => ({ ...m, [name]: value, follow: false }),
    Mode: ({ mode }) => ({
      ...m,
      follow: false,
      mode,
      confirm: "",
      source: false,
      error: "",
    }),
    Choose: ({ id }): Model => ({
      ...m,
      follow: false,
      selected: id,
      compare: m.compare === id ? "" : m.compare,
      confirm: "",
      mode: "Browse",
      source: false,
    }),
    Pair: () => ({ ...m, pair: !m.pair }),
    Phone: () => ({ ...m, follow: false, phone: !m.phone }),
    Source: () => ({ ...m, follow: false, source: !m.source }),
    Request: ({ action }): Model =>
      m.request
        ? m
        : {
            ...m,
            request: action,
            focus: "",
            follow: !DesignAction.guards.Wait(action),
            ...(DesignAction.guards.Create(action)
              ? { mode: "Browse" as const, selected: selected(m)?.id ?? "" }
              : undefined),
            attempt: m.attempt + 1,
            error: "",
            confirm: "",
          },
    Cancel: ({ id }) => ({
      ...m,
      attempt: m.attempt + 1,
      request: DesignAction.cases.Stop.make({ id }),
    }),
    Implement: () => m,
    Loaded: ({ attempt, reply, error }): Model => {
      if (attempt !== m.attempt) return m;
      const action = m.request;
      const base = { ...m, request: null, error };

      if (!reply || !action) {
        if (task && task.status !== "running" && error === task.error)
          return { ...base, error: "" };

        return base;
      }

      const { book, changed } = reply;
      const is = DesignAction.guards;
      const next = { ...base, book, changed };
      const loading = is.Load(action);

      if (loading || is.Guidance(action)) {
        next.guidance = book.guidance;
        next.provider = book.kit?.provider ?? m.provider;
      }

      if (reply.pending)
        return {
          ...next,
          attempt: m.attempt + 1,
          request: DesignAction.cases.Wait.make({ id: reply.pending }),
          selected: selected(next)?.id ?? "",
          tab: !m.follow
            ? m.tab
            : task && DesignAction.guards.Create(task.action)
              ? "Prototypes"
              : "System",
        };

      if (loading && task && task.status !== "running" && m.follow)
        return inspect(next, task);

      if (is.Create(action) || is.Wait(action)) {
        if (!m.follow) return next;
        const added = book.versions.length - m.book.versions.length;

        if (added > 0)
          return {
            ...next,
            tab: "Prototypes",
            mode: "Browse",
            source: false,
            brief: "",
            selected: book.versions[0].id,
            compare: added > 1 ? book.versions[1].id : "",
          };
      }

      if (
        (is.Research(action) || is.Apply(action) || is.Review(action)) &&
        m.follow
      )
        return { ...next, tab: "System", search: "", group: "All" };

      if (is.Save(action))
        return {
          ...next,
          tab: "Prototypes",
          mode: "Browse",
          title: "",
          html: "",
          source: false,
          selected: book.versions[0].id,
          compare: "",
        };

      if (is.Delete(action))
        return {
          ...next,
          confirm: "",
          selected: "",
          compare: "",
          source: false,
        };

      return next;
    },
  });
}
