import { Task, DesignWork } from "../../../shared/tasks.ts";
import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import {
  Book,
  DesignAction,
  DesignReply,
  Designer,
  emptyBook,
} from "../../../shared/design.ts";

export const tabs = ["System", "Guidance", "Archive"] as const;
const Tab = S.Literals(tabs);
const Field = S.Literals(["search", "guidance", "group", "confirm", "saved"]);

export const Model = S.Struct({
  focus: S.String,
  book: Book,
  changed: S.Array(S.String),
  provider: Designer,
  tab: Tab,
  search: S.String,
  guidance: S.String,
  group: S.String,
  saved: S.String,
  confirm: S.String,
  attempt: S.Int,
  request: S.NullOr(DesignAction),
  error: S.String,
});

export type Model = typeof Model.Type;

export const initial: Model = {
  focus: "",
  book: emptyBook,
  changed: [],
  provider: "codex",
  tab: "System",
  search: "",
  guidance: "",
  group: "All",
  saved: "",
  confirm: "",
  attempt: 0,
  request: DesignAction.cases.Load.make({}),
  error: "",
};

export const Draft = UiSchema.TaggedEnum({
  Dismiss: { id: S.String },
});

export type Draft = typeof Draft.Type;

export const Event = UiSchema.TaggedEnum({
  Tab: { tab: Tab },
  Provider: { provider: Designer },
  Field: { name: Field, value: S.String },
  Request: { action: DesignAction },
  Cancel: { id: S.String },
  Inspect: { task: Task.cases.Design },
  Dismiss: { id: S.String },
  Loaded: { attempt: S.Int, reply: S.NullOr(DesignReply), error: S.String },
});

export type Event = typeof Event.Type;

export function update(m: Model, event: Event): Model {
  const is = DesignAction.guards;

  return Event.match(event, {
    Inspect: ({ task }): Model => ({
      ...m,
      focus: task.id,
      provider: task.action.provider,
      tab: DesignWork.guards.Create(task.action) ? "Archive" : "System",
      saved: task.versions[0] ?? "",
      search: "",
      group: "All",
      confirm: "",
      error: "",
    }),
    Dismiss: () => m,
    Tab: ({ tab }) => ({ ...m, tab, confirm: "" }),
    Provider: ({ provider }) => ({ ...m, provider }),
    Field: ({ name, value }) => ({ ...m, [name]: value }),
    Request: ({ action }) =>
      m.request
        ? m
        : {
            ...m,
            request: action,
            focus: is.Wait(action) ? m.focus : "",
            attempt: m.attempt + 1,
            error: "",
            confirm: "",
          },
    Cancel: ({ id }) => ({
      ...m,
      attempt: m.attempt + 1,
      request: DesignAction.cases.Stop.make({ id }),
    }),
    Loaded: ({ attempt, reply, error }): Model => {
      if (attempt !== m.attempt) return m;
      const action = m.request;
      const next = { ...m, request: null, error };

      if (!reply || !action) return next;
      const { book, changed, pending } = reply;
      const loading = is.Load(action);
      // A background job must never replace guidance typed while it ran.
      const untouched = m.guidance === m.book.guidance;

      return {
        ...next,
        book,
        changed,
        guidance:
          untouched || (is.Guidance(action) && action.text === m.guidance)
            ? book.guidance
            : m.guidance,
        provider:
          loading && !m.focus ? (book.kit?.provider ?? m.provider) : m.provider,
        ...(pending
          ? {
              attempt: m.attempt + 1,
              request: DesignAction.cases.Wait.make({ id: pending }),
            }
          : undefined),
      };
    },
  });
}
