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

export const Draft = UiSchema.TaggedEnum({ Implement: { text: S.String } });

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
  Cancel: {},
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

export function update(m: Model, event: Event): Model {
  return Event.match(event, {
    Tab: ({ tab }) => ({ ...m, tab, confirm: "" }),
    Provider: ({ provider }) => ({ ...m, provider }),
    Field: ({ name, value }) => ({ ...m, [name]: value }),
    Mode: ({ mode }) => ({ ...m, mode, confirm: "", source: false, error: "" }),
    Choose: ({ id }): Model => ({
      ...m,
      selected: id,
      compare: m.compare === id ? "" : m.compare,
      confirm: "",
      mode: "Browse",
      source: false,
    }),
    Pair: () => ({ ...m, pair: !m.pair }),
    Phone: () => ({ ...m, phone: !m.phone }),
    Source: () => ({ ...m, source: !m.source }),
    Request: ({ action }) =>
      m.request
        ? m
        : {
            ...m,
            request: action,
            attempt: m.attempt + 1,
            error: "",
            confirm: "",
          },
    Cancel: () => ({
      ...m,
      attempt: m.attempt + 1,
      request: DesignAction.cases.Stop.make({}),
    }),
    Implement: () => m,
    Loaded: ({ attempt, reply, error }): Model => {
      if (attempt !== m.attempt) return m;
      const action = m.request;
      const base = { ...m, request: null, error };

      if (!reply || !action) return base;
      const { book, changed } = reply;
      const is = DesignAction.guards;
      const next = { ...base, book, changed };

      if (reply.pending)
        return {
          ...next,
          attempt: m.attempt + 1,
          request: DesignAction.cases.Wait.make({}),
          guidance: book.guidance,
          tab: reply.pending === "Create" ? "Prototypes" : "System",
        };

      if (is.Wait(action) && book.versions.length > m.book.versions.length)
        return {
          ...next,
          tab: "Prototypes",
          selected: book.versions[0].id,
          compare:
            book.versions.length > m.book.versions.length + 1
              ? book.versions[1].id
              : "",
        };

      if (
        is.Load(action) ||
        is.Guidance(action) ||
        is.Wait(action) ||
        is.Stop(action)
      )
        return {
          ...next,
          guidance: book.guidance,
          provider: book.kit?.provider ?? m.provider,
        };

      if (is.Research(action) || is.Apply(action) || is.Review(action))
        return { ...next, tab: "System", search: "", group: "All" };

      if (is.Save(action) || is.Create(action))
        return {
          ...next,
          tab: "Prototypes",
          mode: "Browse",
          brief: "",
          title: "",
          html: "",
          source: false,
          selected: book.versions[0].id,
          compare: is.Create(action) && action.pair ? book.versions[1].id : "",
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
