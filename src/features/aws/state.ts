import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import {
  AwsAction,
  AwsProfile,
  AwsIdentity,
  AwsSource,
  AwsReply,
  AwsQuery,
  AwsResult,
} from "../../../shared/aws.ts";

export const Panel = S.Struct({
  profiles: S.Array(AwsProfile),
  profile: S.String,
  region: S.String,
  identity: S.NullOr(AwsIdentity),
  enabled: S.NullOr(AwsSource),
  groups: S.Array(S.String),
  more: S.Boolean,
  group: S.String,
  query: AwsQuery,
  result: S.NullOr(AwsResult),
  filter: S.String,
  request: S.NullOr(AwsAction),
  attempt: S.Int,
  error: S.String,
});

export type Panel = typeof Panel.Type;

export const initial = Panel.make({
  profiles: [],
  profile: "",
  region: "",
  identity: null,
  enabled: null,
  groups: [],
  more: false,
  group: "",
  query: { mode: "Trend", minutes: 30 },
  result: null,
  filter: "",
  request: AwsAction.cases.Profiles.make({}),
  attempt: 0,
  error: "",
});

export const Draft = UiSchema.TaggedEnum({ Quote: { text: S.String } });

export const Event = UiSchema.TaggedEnum({
  Field: {
    name: S.Literals(["profile", "region", "group", "filter"]),
    value: S.String,
  },
  Change: { query: AwsQuery },
  Request: { action: AwsAction },
  Cancel: {},
  Manual: {},
  Loaded: { attempt: S.Int, reply: AwsReply },
  Quote: { text: S.String },
});

export type Event = typeof Event.Type;

function start(m: Panel, request: AwsAction | null): Panel {
  return { ...m, request, attempt: m.attempt + 1, error: "" };
}

export function update(m: Panel, event: Event): Panel {
  return Event.match(event, {
    Field: ({ name, value }) => {
      if (name === "filter") return { ...m, filter: value };

      if (m.request || m.enabled) return m;

      if (name === "group")
        return { ...m, group: value, result: null, filter: "", error: "" };

      const region =
        name === "profile"
          ? (m.profiles.find((p) => p.name === value)?.region ?? "")
          : value;

      return {
        ...initial,
        profiles: m.profiles,
        profile: name === "profile" ? value : m.profile,
        region,
        request: null,
        attempt: m.attempt,
      };
    },
    Quote: () => m,
    Change: ({ query }) =>
      m.request ? m : { ...m, query, result: null, filter: "" },
    Request: ({ action }) => start(m, action),
    Cancel: () => start(m, null),
    Manual: () => ({
      ...m,
      groups: [],
      group: "",
      result: null,
      more: false,
      error: "",
    }),
    Loaded: ({ attempt, reply }) => {
      if (attempt !== m.attempt || !m.request) return m;
      const next = { ...m, request: null };

      return AwsReply.match(reply, {
        Profiles: ({ items, enabled }) => {
          const profile =
            items.find((p) => p.name === (enabled?.profile || m.profile)) ??
            items.find((p) => p.name === "default") ??
            items[0];

          return {
            ...initial,
            attempt,
            request: null,
            profiles: items,
            profile: enabled?.profile ?? profile?.name ?? "",
            region: enabled?.region ?? profile?.region ?? "",
            enabled,
            identity: enabled,
            group: enabled?.group ?? "",
          };
        },
        Connected: ({ identity }) =>
          start(
            {
              ...next,
              identity,
              enabled: null,
              result: null,
              groups: [],
              group: "",
            },
            AwsAction.cases.Groups.make({ identity, prefix: "" }),
          ),
        Groups: ({ items, more }) => ({
          ...next,
          groups: items,
          more,
          group: items.length === 1 ? items[0] : items.length ? "" : m.group,
          error: items.length
            ? ""
            : "No groups found. Try a different prefix or enter the full group name.",
        }),
        Access: ({ enabled }) => ({ ...next, enabled }),
        Result: ({ result }) => ({ ...next, result, filter: "" }),
        Error: ({ kind, message }) => {
          if (
            kind === "Changed" ||
            kind === "Credentials" ||
            AwsAction.guards.Connect(m.request) ||
            AwsAction.guards.Login(m.request)
          )
            return {
              ...next,
              identity: null,
              enabled: null,
              result: null,
              error: message,
            };

          return { ...next, error: message };
        },
      });
    },
  });
}
