import { services, resources } from "../../../shared/observability.ts";
import { Mount, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Schema as S, Stream } from "effect";
import {
  AwsAction,
  AwsReply,
  AwsSource,
  AwsTarget,
  windows,
  modes,
  type AwsSummary,
} from "../../../shared/aws.ts";
import { sizeLabel } from "../../../shared/uploads.ts";
import {
  Button,
  Icon,
  inputStyle,
  Segmented,
  Switch,
} from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import { Draft, Event, Panel, initial, update } from "./state.ts";
import "./aws.css";
import { incidentView } from "./incident.ts";

export const request = Mount.makeStream(
  "CloudWatchRequest",
  { args: { id: S.String, attempt: S.Number, action: AwsAction } },
  (_node: HTMLElement, { id, attempt, action }) =>
    Stream.fromEffect(
      Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch("/api/aws", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Factory-Code": "1",
            },
            body: JSON.stringify({ id, action }),
            signal,
          });

          const data: unknown = await response.json();

          return response.ok
            ? S.decodeUnknownSync(AwsReply)(data)
            : AwsReply.cases.Error.make({
                kind: "Unavailable",
                message: S.decodeUnknownSync(S.String)(data),
              });
        },
        catch: () =>
          AwsReply.cases.Error.make({
            kind: "Unavailable",
            message: "Cannot reach AWS from this workspace.",
          }),
      }).pipe(
        Effect.match({
          onSuccess: (reply) => Event.Loaded({ attempt, reply }),
          onFailure: (reply) => Event.Loaded({ attempt, reply }),
        }),
      ),
    ),
);

function time(seconds: number) {
  return new Date(seconds * 1000).toISOString().slice(11, 16);
}

export function summary<M>(h: Html.H<M>, s: AwsSummary) {
  const max = Math.max(1, ...s.buckets);
  const start = s.end - s.minutes * 60;

  const label = {
    Trend: "error matches",
    Errors: "recent matches",
    Recent: "recent events",
  }[s.mode];

  return h.div.class("aws-summary").children(
    h.div
      .class("aws-line")
      .children(
        h.strong(s.count.toLocaleString() + " " + label),
        h.small(sizeLabel(s.scanned) + " scanned"),
      ),
    s.buckets.length > 0 &&
      h.div
        .class("aws-chart")
        .attrs({
          role: "img",
          "aria-label":
            s.count +
            " matches in " +
            s.minutes +
            " minutes, peak " +
            Math.max(...s.buckets) +
            " per minute",
        })
        .children(
          s.buckets.map((n, i) =>
            h.i
              .attr("title", time(start + i * 60) + " UTC · " + n)
              .style({ height: (100 * n) / max + "%" }),
          ),
        ),
    h.div
      .class("aws-line")
      .children(
        h.small(
          new Date(start * 1000).toISOString().slice(0, 10) +
            " · " +
            time(start) +
            "–" +
            time(s.end) +
            " UTC",
        ),
        h.small(s.region),
      ),
    h.code(s.group),
  );
}

type H = Html.H<Event>;

const actions = AwsAction.cases;

function send(action: AwsAction) {
  return Event.Request({ action });
}

function field(
  h: H,
  m: Panel,
  name: "region" | "group" | "filter" | "resource" | "traceId" | "costTag",
  label: string,
  placeholder: string,
) {
  return h.label.children(
    label,
    h.input
      .class(inputStyle)
      .attrs({ "aria-label": label, placeholder, spellcheck: "false" })
      .value(m[name])
      .disabled(name !== "filter" && !!(m.request || m.enabled))
      .on("input", (e) => Event.Field({ name, value: e.value.slice(0, 512) })),
  );
}

function connection(h: H, m: Panel) {
  const busy = !!m.request;
  const profile = m.profiles.find((p) => p.name === m.profile);
  const target = { profile: m.profile, region: m.region.trim() };
  const disabled = busy || !!m.enabled || !S.is(AwsTarget)(target);
  const verified = m.identity;

  if (verified)
    return h.section.class("aws-identity").children(
      h.div.class("aws-line").children(
        h.div
          .class("line")
          .children(
            Icon(h, "CircleCheck", 15),
            h.strong("Account " + verified.account),
          ),
        !m.enabled &&
          Button(h, {
            label: "Switch profile",
            variant: "plain",
            disabled: busy,
            onClick: send(actions.Profiles.make({})),
          }),
      ),
      h.div
        .class("aws-line")
        .children(h.span(verified.profile), h.small(verified.region)),
      h.code(verified.arn),
    );

  return h.section.class("aws-controls").children(
    h.div.class("aws-line").children(
      h.h3("AWS connection"),
      Button(h, {
        label: "Refresh profiles",
        icon: "RefreshCw",
        variant: "icon",
        disabled: busy || !!m.enabled,
        onClick: send(actions.Profiles.make({})),
      }),
    ),
    !m.profiles.length &&
      !busy &&
      h.div
        .class("aws-empty")
        .children(
          h.strong("No AWS profiles found"),
          h.p(
            "Add a trusted AWS profile on this machine, then refresh profiles.",
          ),
          m.cli
            ? h.code("aws configure sso")
            : h.small(
                "AWS CLI unavailable. You can also configure a shared AWS profile manually.",
              ),
        ),
    !!m.profiles.length &&
      h.div.class("aws-inputs").children(
        h.label.children(
          "Profile",
          Select(h, {
            key: "profile",
            props: {
              label: "AWS profile",
              value: m.profile,
              framed: true,
              disabled: busy || !!m.enabled,
              options: m.profiles.map((p) => ({
                value: p.name,
                label: p.name + (p.sso ? " · SSO" : ""),
              })),
            },
            onEmit: {
              Changed: ({ value }) => Event.Field({ name: "profile", value }),
            },
          }),
        ),
        field(h, m, "region", "Region", "eu-central-1"),
      ),
    !!m.profiles.length &&
      !m.enabled &&
      h.div.class("aws-line").children(
        Button(h, {
          label: "Connect",
          icon: "ShieldCheck",
          variant: "primary",
          disabled,
          onClick: disabled
            ? Event.Cancel()
            : send(actions.Connect.make({ target })),
        }),
        profile?.sso &&
          m.cli &&
          Button(h, {
            label: "Sign in with AWS SSO",
            variant: "plain",
            disabled,
            onClick: disabled
              ? Event.Cancel()
              : send(actions.Login.make({ target })),
          }),
      ),
    profile?.sso &&
      !m.cli &&
      h.small(
        "AWS CLI unavailable. Connect using a cached SSO session or install the CLI to sign in.",
      ),
    !!profile &&
      h.small(
        "Uses your local AWS configuration. Connect only with a trusted profile.",
      ),
  );
}

function optionalSources(h: H, m: Panel) {
  const disabled = !!(m.request || m.enabled);

  const scope = [
    m.service,
    m.traceId.trim() ? "X-Ray" : "",
    m.costs ? "Cost Explorer" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return h.details.class("cw-extras").children(
    h.summary("Optional sources" + (scope ? " · " + scope : "")),
    h.div.class("aws-controls").children(
      h.label.children(
        "CloudWatch metrics",
        Select(h, {
          key: "aws-resource",
          props: {
            label: "Metric service",
            framed: true,
            disabled,
            value: m.service,
            options: [
              { value: "", label: "No metrics" },
              ...services.map((value) => ({ value, label: value })),
            ],
          },
          onEmit: {
            Changed: ({ value }) =>
              Event.Service({ value: services.find((s) => s === value) ?? "" }),
          },
        }),
      ),
      m.service &&
        field(h, m, "resource", resources[m.service], resources[m.service]),
      m.service === "CloudFront" &&
        h.small("Global distribution metrics are read in us-east-1."),
      m.service === "ECS" &&
        m.resource &&
        !/^[^/]+\/[^/]+$/.test(m.resource.trim()) &&
        h.small("Enter both names as cluster/service."),
      field(h, m, "traceId", "X-Ray trace ID", "Leave blank to skip tracing"),
      m.traceId.trim() &&
        !/^1-[0-9a-f]{8}-[0-9a-f]{24}$/.test(m.traceId.trim()) &&
        h.small(
          "Use 1 followed by 8 and 24 lowercase hex digits separated by hyphens.",
        ),
      h.div.class("aws-line").children(
        h.strong("Cost Explorer"),
        Switch(h, {
          label: "Allow account service costs",
          checked: m.costs,
          disabled,
          onToggle: () => Event.Costs(),
        }),
      ),
      m.costs &&
        field(
          h,
          m,
          "costTag",
          "Cost allocation tag (optional)",
          "e.g. Workload",
        ),
      m.costs &&
        m.costTag.trim().length > 128 &&
        h.small("Use a tag key of up to 128 characters."),
      h.small(
        "Costs cover all regions of this account for the last 14 completed UTC days. Each selected source allows read-only queries and sends results to your agent. AWS charges may apply.",
      ),
      m.enabled && h.small("Disconnect to change approved sources."),
    ),
  );
}

function investigation(h: H, m: Panel, inline = false, locked = false) {
  const identity = m.identity;

  if (!identity) return false;

  const source = {
    ...identity,
    group: m.group.trim(),
    ...(m.service && {
      resource: { service: m.service, name: m.resource.trim() },
    }),
    ...(m.traceId.trim() && { trace: m.traceId.trim() }),
    ...(m.costs && { costs: true }),
    ...(m.costs && m.costTag.trim() && { costTag: m.costTag.trim() }),
  };

  const valid = S.is(AwsSource)(source);
  const busy = !!m.request;

  const scope = h.div.class("aws-controls").children(
    connection(h, m),
    m.enabled
      ? h.code(m.group)
      : h.div.class("aws-search").children(
          m.groups.length
            ? h.label.children(
                "Log group",
                Select(h, {
                  key: "group",
                  props: {
                    label: "Available log groups",
                    value: m.groups.includes(m.group) ? m.group : "",
                    framed: true,
                    disabled: busy,
                    options: [
                      {
                        label: "Choose a log group…",
                        value: "",
                        disabled: true,
                      },
                      ...m.groups.map((value) => ({ value, label: value })),
                    ],
                  },
                  onEmit: {
                    Changed: ({ value }) =>
                      Event.Field({ name: "group", value }),
                  },
                }),
              )
            : field(h, m, "group", "Log group name or prefix", "/aws/lambda/"),
          Button(h, {
            label: m.groups.length
              ? "Enter a group name or prefix"
              : "Find groups",
            variant: "icon",
            icon: m.groups.length ? "Pencil" : "Search",
            disabled: busy,
            onClick: m.groups.length
              ? Event.Manual()
              : send(actions.Groups.make({ identity, prefix: m.group.trim() })),
          }),
        ),
    !m.enabled &&
      m.more &&
      h.small("First 50 · enter a narrower prefix to search"),
    optionalSources(h, m),
    h.div.class("aws-line").children(
      inline
        ? Button(h, {
            label: m.enabled ? "Continue investigation" : "Allow & investigate",
            icon: "ShieldCheck",
            variant: "primary",
            disabled: locked || busy || !valid,
            onClick: m.enabled
              ? Event.Continue()
              : valid
                ? send(actions.Enable.make({ source }))
                : Event.Cancel(),
          })
        : [
            h.strong("Agent access"),
            Switch(h, {
              label: "Allow CloudWatch queries in this thread",
              checked: !!m.enabled,
              disabled: !m.enabled && (busy || !valid),
              onToggle: () =>
                send(
                  m.enabled
                    ? actions.Disconnect.make({})
                    : actions.Enable.make({ source }),
                ),
            }),
          ],
    ),
    h.small(
      "Allow this thread’s agent to query the selected group until disconnected or the server restarts. Queries can incur AWS charges. Your provider may retain log excerpts.",
    ),
  );

  if (inline) return scope;

  return h.section.class("aws-investigation").children(
    m.compact
      ? h.details
          .class("inc-scope")
          .children(
            h.summary.children(
              h.span
                .class("line")
                .children(
                  Icon(h, "ChevronRight", 14),
                  h.strong.class("truncate").children(m.group),
                ),
              h.small(
                identity.account +
                  " · " +
                  identity.region +
                  " · Agent " +
                  (m.enabled ? "on" : "off"),
              ),
            ),
            scope,
          )
      : scope,
    h.div
      .class("aws-line aws-options")
      .children(
        Segmented(
          h,
          "Query type",
          m.overview ? "Incident" : m.query.mode,
          ["Incident", ...modes] as const,
          (mode) =>
            mode === "Incident"
              ? Event.Overview()
              : Event.Change({ query: { ...m.query, mode } }),
        ),
      ),
    m.overview
      ? incidentOptions(h, m, source, valid)
      : h.div.class("aws-controls aws-basic").children(
          Select(h, {
            key: "minutes",
            props: {
              label: "Time window",
              value: String(m.query.minutes),
              disabled: busy,
              options: windows.map((n) => ({
                label: n + " min",
                value: String(n),
              })),
            },
            onEmit: {
              Changed: ({ value }) =>
                Event.Change({
                  query: {
                    ...m.query,
                    minutes: windows.find((n) => String(n) === value) ?? 30,
                  },
                }),
            },
          }),
          h.small(
            (m.query.mode === "Trend"
              ? "Count matches per minute. "
              : "Show up to 40 " +
                (m.query.mode === "Errors" ? "matches" : "events") +
                ". ") +
              (m.query.mode === "Recent"
                ? ""
                : "Matches error, exception, fatal or timeout. ") +
              "Uses complete minutes. AWS scan charges may apply.",
          ),
          !busy &&
            Button(h, {
              label: "Run query",
              icon: "Play",
              variant: "primary",
              disabled: !valid,
              onClick: valid
                ? send(actions.Query.make({ source, query: m.query }))
                : Event.Cancel(),
            }),
        ),
  );
}

function incidentOptions(h: H, m: Panel, source: AwsSource, valid: boolean) {
  const seconds = m.until ? Date.parse(m.until + "Z") / 1000 : null;

  const disabled =
    !valid ||
    (seconds !== null &&
      (!Number.isInteger(seconds) ||
        seconds < 946684800 ||
        seconds > 4102444800));

  return h.div.class("incident-options").children(
    h.div.class("aws-line inc-range").children(
      Select(h, {
        key: "incident-range",
        props: {
          label: "Incident duration",
          value: String(m.minutes),
          disabled: !!m.request,
          options: [5, ...windows].map((n) => ({
            label: n + " min",
            value: String(n),
          })),
        },
        onEmit: {
          Changed: ({ value }) =>
            Event.Range({
              minutes: windows.find((n) => String(n) === value) ?? 5,
            }),
        },
      }),
      h.label.class("inc-end").children(
        "End · UTC",
        h.input
          .attrs({
            type: "datetime-local",
            "aria-label": "Window end in UTC",
            title:
              "End time in UTC. Leave empty for the latest complete minute.",
          })
          .value(m.until)
          .disabled(!!m.request)
          .on("change", (e) => Event.Until({ value: e.value })),
      ),
      m.until
        ? Button(h, {
            label: "Use now",
            variant: "plain",
            disabled: !!m.request,
            onClick: Event.Until({ value: "" }),
          })
        : h.small("Now"),
      !m.request &&
        Button(h, {
          label: m.snapshot ? "Refresh" : "Analyze incident",
          icon: m.snapshot ? "RefreshCw" : "Play",
          variant: "primary",
          disabled,
          onClick: disabled
            ? Event.Cancel()
            : send(
                actions.Inspect.make({
                  source,
                  window: { minutes: m.minutes, end: seconds },
                }),
              ),
        }),
    ),
    !m.snapshot &&
      h.small(
        "Includes the previous " +
          m.minutes +
          " minutes for comparison. AWS scan charges may apply.",
      ),
  );
}

function results(h: H, m: Panel) {
  if (!m.result) return false;
  const { summary: s, logs } = m.result;

  const evidence =
    "CloudWatch Logs · " +
    s.group +
    " · " +
    s.region +
    " · " +
    s.minutes +
    " minutes ending " +
    new Date(s.end * 1000).toISOString();

  const shown = logs.filter((l) =>
    l.message.toLowerCase().includes(m.filter.toLowerCase()),
  );

  return h.section.class("aws-results").children(
    summary(h, s),
    s.mode === "Trend" &&
      Button(h, {
        label: "Investigate with agent",
        icon: "MessageSquare",
        onClick: Event.Quote({
          text:
            "Investigate these error matches and check the relevant code.\n\n" +
            evidence +
            "\nMatches per minute: " +
            s.buckets.join(", "),
        }),
      }),
    !!logs.length &&
      field(h, m, "filter", "Filter results", "Filter loaded messages"),
    !!logs.length && !shown.length && h.p("No matching messages."),
    !!logs.length &&
      h.small(
        "Messages are shortened to 800 characters. Check for sensitive data before sharing.",
      ),
    shown.map((log) =>
      h.article.children(
        h.div.class("aws-line").children(
          h.small(log.time + " UTC"),
          Button(h, {
            label: "Add to draft",
            variant: "plain",
            icon: "Quote",
            onClick: Event.Quote({
              text:
                evidence +
                "\n> " +
                log.time +
                " UTC · " +
                log.message.replaceAll("\n", "\n> "),
            }),
          }),
        ),
        h.pre(log.message),
      ),
    ),
  );
}

export const CloudWatch = Html.component({
  name: "CloudWatch",
  props: S.Struct({ id: S.String }),
  model: Panel,
  message: Event,
  events: Draft,
}).make({
  init: () => initial,
  update: ($, e) => {
    if (Event.guards.Quote(e)) return $.emit(Draft.Quote({ text: e.text }));
    const next = update($.model, e);

    if ($.model.enabled && !next.enabled)
      return $.evolve(next).emit(Draft.Revoked());

    return next;
  },
  view: (h, m) =>
    h.div
      .class("aws-panel scroll")
      .children(
        h.div
          .class("line")
          .children(Icon(h, "Cloud", 20), h.h2("CloudWatch Logs")),
        m.identity ? investigation(h, m) : connection(h, m),
        status(h, m, h.props.id),
        m.snapshot ? incidentView(h, m, m.snapshot) : results(h, m),
      ),
});

function status(h: H, m: Panel, id: string) {
  return [
    m.request &&
      h.div
        .key("request-" + m.attempt)
        .class("aws-line")
        .attr("role", "status")
        .onMount(request({ id, attempt: m.attempt, action: m.request }))
        .children(
          AwsAction.guards.Login(m.request)
            ? "Complete sign-in in your browser…"
            : AwsAction.guards.Query(m.request) ||
                AwsAction.guards.Inspect(m.request)
              ? "Running query…"
              : "Contacting AWS…",
          (AwsAction.guards.Query(m.request) ||
            AwsAction.guards.Inspect(m.request) ||
            AwsAction.guards.Login(m.request)) &&
            Button(h, { label: "Cancel", onClick: Event.Cancel() }),
        ),
    m.error && h.div.class("error").attr("role", "alert").children(m.error),
  ];
}

const SetupResult = UiSchema.TaggedEnum({ Approved: {}, Dismissed: {} });

export const CloudWatchSetup = Html.component({
  name: "CloudWatchSetup",
  props: S.Struct({ id: S.String, locked: S.Boolean }),
  model: Panel,
  message: Event,
  events: SetupResult,
}).make({
  init: () => initial,
  update: ($, e) => {
    if (Event.guards.Continue(e) && $.model.enabled && !$.props.locked)
      return $.emit(SetupResult.Approved());

    if (Event.guards.Dismiss(e)) return $.emit(SetupResult.Dismissed());
    const next = update($.model, e);

    if (
      Event.guards.Loaded(e) &&
      next.enabled &&
      !$.props.locked &&
      $.model.request &&
      AwsAction.guards.Enable($.model.request) &&
      next.request === null
    )
      return $.evolve(next).emit(SetupResult.Approved());

    return next;
  },
  view: (h, m) =>
    h.div.class("aws-panel aws-inline-setup").children(
      h.div.class("aws-line").children(
        h.div
          .class("line")
          .children(Icon(h, "Cloud", 18), h.h2("Connect CloudWatch")),
        Button(h, {
          label: "Dismiss",
          variant: "plain",
          disabled: !!m.request && AwsAction.guards.Enable(m.request),
          onClick: Event.Dismiss(),
        }),
      ),
      m.identity ? investigation(h, m, true, h.props.locked) : connection(h, m),
      status(h, m, h.props.id),
    ),
});
