import { Report, services } from "../../../shared/observability.ts";
import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import {
  AwsAction,
  Incident,
  IncidentWindow,
  AwsProfile,
  AwsIdentity,
  AwsSource,
  AwsReply,
  AwsQuery,
  AwsResult,
} from "../../../shared/aws.ts";

export const Charts = ["Area", "Line", "Bars"] as const;

const focus = S.Struct({
  minute: S.NullOr(S.Int),
  level: S.String,
  pattern: S.String,
  trace: S.String,
});

const clear = { minute: null, level: "", pattern: "", trace: "" };

const reset = {
  snapshot: null,
  focus: clear,
  filter: "",
  limit: 20,
  result: null,
};

export const Panel = S.Struct({
  report: S.NullOr(Report),
  service: S.Literals(["", ...services]),
  resource: S.String,
  traceId: S.String,
  costs: S.Boolean,
  costTag: S.String,
  profiles: S.Array(AwsProfile),
  cli: S.Boolean,
  compare: S.Boolean,
  profile: S.String,
  region: S.String,
  identity: S.NullOr(AwsIdentity),
  enabled: S.NullOr(AwsSource),
  groups: S.Array(S.String),
  more: S.Boolean,
  group: S.String,
  query: AwsQuery,
  overview: S.Boolean,
  compact: S.Boolean,
  minutes: IncidentWindow.fields.minutes,
  until: S.String,
  snapshot: S.NullOr(Incident),
  chart: S.Literals(Charts),
  focus,
  limit: S.Int,
  result: S.NullOr(AwsResult),
  filter: S.String,
  request: S.NullOr(AwsAction),
  attempt: S.Int,
  error: S.String,
});

export type Panel = typeof Panel.Type;

export const initial = Panel.make({
  report: null,
  service: "",
  resource: "",
  traceId: "",
  costs: false,
  costTag: "",
  profiles: [],
  cli: false,
  compare: false,
  profile: "",
  region: "",
  identity: null,
  enabled: null,
  groups: [],
  more: false,
  group: "",
  overview: true,
  compact: false,
  minutes: 30,
  until: "",
  chart: "Area",
  snapshot: null,
  focus: clear,
  limit: 20,
  query: { mode: "Trend", minutes: 30 },
  result: null,
  filter: "",
  request: AwsAction.cases.Profiles.make({}),
  attempt: 0,
  error: "",
});

export const Draft = UiSchema.TaggedEnum({
  Quote: { text: S.String },
  Revoked: {},
});

export const Event = UiSchema.TaggedEnum({
  Service: { value: S.Literals(["", ...services]) },
  Costs: {},
  Field: {
    name: S.Literals([
      "profile",
      "region",
      "group",
      "filter",
      "resource",
      "traceId",
      "costTag",
    ]),
    value: S.String,
  },
  Change: { query: AwsQuery },
  Overview: {},
  Range: { minutes: IncidentWindow.fields.minutes },
  Until: { value: S.String },
  Chart: { value: S.Literals(Charts) },
  Focus: { value: focus },
  More: {},
  Request: { action: AwsAction },
  Cancel: {},
  Continue: {},
  Dismiss: {},
  Compare: {},
  Settings: {},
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
    Service: ({ value }) =>
      m.request || m.enabled ? m : { ...m, service: value, resource: "" },
    Costs: () => (m.request || m.enabled ? m : { ...m, costs: !m.costs }),
    Field: ({ name, value }) => {
      if (name === "filter") return { ...m, filter: value, limit: 20 };

      if (m.request || m.enabled) return m;

      if (name === "resource" || name === "traceId" || name === "costTag")
        return { ...m, [name]: value };

      if (name === "group")
        return { ...m, group: value, compact: false, ...reset, error: "" };

      const region =
        name === "profile"
          ? (m.profiles.find((p) => p.name === value)?.region ?? "")
          : value;

      return {
        ...initial,
        profiles: m.profiles,
        cli: m.cli,
        profile: name === "profile" ? value : m.profile,
        region,
        request: null,
        attempt: m.attempt,
      };
    },
    Quote: () => m,
    Settings: () => m,
    Continue: () => m,
    Dismiss: () => m,
    Compare: () => ({ ...m, compare: !m.compare }),
    Change: ({ query }) =>
      m.request ||
      (!m.overview &&
        m.query.mode === query.mode &&
        m.query.minutes === query.minutes)
        ? m
        : { ...m, query, overview: false, compact: false, ...reset },
    Overview: () =>
      m.request || m.overview ? m : { ...m, overview: true, ...reset },
    Range: ({ minutes }) => ({ ...m, minutes, ...reset }),
    Until: ({ value }) => ({ ...m, until: value, ...reset }),
    Chart: ({ value }) => ({ ...m, chart: value }),
    Focus: ({ value }) => ({ ...m, focus: value, limit: 20, filter: "" }),
    More: () => ({ ...m, limit: m.limit + 40 }),
    Request: ({ action }) => start(m, action),
    Cancel: () => start(m, null),
    Manual: () => ({
      ...m,
      groups: [],
      compact: false,
      group: "",
      ...reset,
      more: false,
      error: "",
    }),
    Loaded: ({ attempt, reply }) => {
      if (attempt !== m.attempt || !m.request) return m;
      const next = { ...m, request: null };

      return AwsReply.match(reply, {
        Profiles: ({ items, enabled, cli }) => {
          const profile =
            items.find((p) => p.name === (enabled?.profile || m.profile)) ??
            items.find((p) => p.name === "default") ??
            items[0];

          return {
            ...initial,
            attempt,
            request: null,
            profiles: items,
            cli,
            profile: enabled?.profile ?? profile?.name ?? "",
            region: enabled?.region ?? profile?.region ?? "",
            enabled,
            identity: enabled,
            group: enabled?.group ?? "",
            service: enabled?.resource?.service ?? initial.service,
            resource: enabled?.resource?.name ?? "",
            traceId: enabled?.trace ?? "",
            costs: enabled?.costs ?? false,
            costTag: enabled?.costTag ?? "",
          };
        },
        Connected: ({ identity }) =>
          start(
            {
              ...next,
              identity,
              enabled: null,
              ...reset,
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
        Incident: ({ snapshot }) => ({
          ...next,
          ...reset,
          snapshot,
          compact: true,
        }),
        Visuals: ({ report }) => ({ ...next, report }),
        Access: ({ enabled }) =>
          enabled
            ? { ...next, enabled }
            : {
                ...next,
                enabled,
                service: initial.service,
                resource: "",
                traceId: "",
                costs: false,
                costTag: "",
                report: null,
              },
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
              ...reset,
              error: message,
            };

          return { ...next, error: message };
        },
      });
    },
  });
}
