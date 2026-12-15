import { available } from "../executable.ts";
import { chart } from "../../../shared/incident.ts";
import { Effect } from "effect";
import {
  AwsAction,
  AwsReply,
  sameIdentity,
  type AwsSource,
  type AwsAgentQuery,
  type Incident,
  type IncidentChart,
  type AwsSummary,
} from "../../../shared/aws.ts";
import * as sdk from "./sdk.ts";
import { failure, investigate, request, inspectIncident } from "./query.ts";

type Access = {
  id: string;
  source: AwsSource;
  report: (summary: AwsSummary) => void;
  publish: (incident: IncidentChart) => void;
  controller: AbortController;
};

const expired = () =>
  failure({
    kind: "Changed",
    message: "AWS access changed. Reconnect in the CloudWatch panel.",
  });

export function awsHost(api = sdk) {
  const enabled = new Map<
    string,
    { source: AwsSource; snapshots: { id: string; snapshot: Incident }[] }
  >();

  const grants = new Map<string, Access>();
  const running = new Map<string, AbortController>();
  let url = "";

  function revoke(id: string) {
    enabled.delete(id);
    running.get(id)?.abort();

    for (const [key, grant] of grants)
      if (grant.id === id) {
        grants.delete(key);
        grant.controller.abort();
      }
  }

  const perform = Effect.fn("AWS.perform")(function* (
    id: string,
    action: Exclude<AwsAction, { _tag: "Snapshot" | "Disconnect" }>,
  ) {
    const profiles = yield* request("AWS profile discovery", () =>
      api.profiles(),
    );

    if (AwsAction.guards.Profiles(action))
      return AwsReply.cases.Profiles.make({
        items: profiles,
        enabled: enabled.get(id)?.source ?? null,
        cli: available("aws"),
      });

    const target =
      "target" in action
        ? action.target
        : "source" in action
          ? action.source
          : action.identity;

    const profile = profiles.find((p) => p.name === target.profile);

    if (!profile) return yield* Effect.fail(expired());

    if (AwsAction.guards.Login(action)) {
      if (!profile.sso) return yield* Effect.fail(expired());
      yield* request("AWS CLI SSO login", (s) =>
        api.login(target.profile, s),
      ).pipe(
        Effect.mapError(() =>
          failure({
            kind: "Credentials",
            message:
              "SSO failed. Check that the AWS CLI is installed and sign in again.",
          }),
        ),
      );
    }

    const client = yield* request("sts:GetCallerIdentity", (s) =>
      api.connect(target, s),
    ).pipe(Effect.timeout("20 seconds"));

    return yield* Effect.gen(function* () {
      const identity = client.identity;

      if ("target" in action)
        return AwsReply.cases.Connected.make({ identity });

      if (
        !sameIdentity(
          identity,
          "source" in action ? action.source : action.identity,
        )
      )
        return yield* Effect.fail(expired());

      if (AwsAction.guards.Enable(action)) {
        enabled.set(id, { source: action.source, snapshots: [] });

        return AwsReply.cases.Access.make({ enabled: action.source });
      }

      if (AwsAction.guards.Groups(action)) {
        const response = yield* request("logs:DescribeLogGroups", (s) =>
          client.groups(action.prefix, s),
        );

        const items =
          response.logGroups?.flatMap((g) =>
            g.logGroupName ? [g.logGroupName] : [],
          ) ?? [];

        return AwsReply.cases.Groups.make({
          items,
          more: !!response.nextToken,
        });
      }

      if (AwsAction.guards.Inspect(action)) {
        const snapshot = yield* inspectIncident(
          client,
          action.source,
          action.window,
        );

        return AwsReply.cases.Incident.make({ snapshot });
      }

      const result = yield* investigate(client, action.source, action.query);

      return AwsReply.cases.Result.make({ result });
    }).pipe(Effect.ensuring(Effect.sync(client.close)));
  });

  function snapshotFor(id: string, key: string | null) {
    const snapshots = enabled.get(id)?.snapshots;

    const saved =
      key === null ? snapshots?.[0] : snapshots?.find((s) => s.id === key);

    return saved
      ? AwsReply.cases.Incident.make(saved)
      : failure({
          kind: "Unavailable",
          message:
            "Log details expired. Ask for a new CloudWatch investigation to reload events.",
        });
  }

  async function handle(
    id: string,
    action: AwsAction,
    signal: AbortSignal,
  ): Promise<AwsReply> {
    if (AwsAction.guards.Snapshot(action)) return snapshotFor(id, action.id);

    if (AwsAction.guards.Disconnect(action)) {
      revoke(id);

      return AwsReply.cases.Access.make({ enabled: null });
    }

    if (
      AwsAction.guards.Connect(action) ||
      AwsAction.guards.Login(action) ||
      AwsAction.guards.Enable(action)
    )
      revoke(id);
    const monitor = !AwsAction.guards.Profiles(action);

    if (monitor && running.has(id))
      return failure({
        kind: "Unavailable",
        message: "Another AWS request is still running in this thread.",
      });
    const controller = new AbortController();

    if (monitor) running.set(id, controller);

    try {
      const response = await Effect.runPromise(
        perform(id, action).pipe(
          Effect.timeout(
            AwsAction.guards.Login(action) ? "205 seconds" : "45 seconds",
          ),
          Effect.catchTag("TimeoutError", () =>
            Effect.succeed(
              failure({
                kind: "Timeout",
                message: "AWS request timed out. Try a shorter window.",
              }),
            ),
          ),
          Effect.catch((error) => Effect.succeed(error)),
        ),
        { signal: AbortSignal.any([signal, controller.signal]) },
      );

      if (
        AwsReply.guards.Error(response) &&
        (response.kind === "Credentials" || response.kind === "Changed")
      )
        revoke(id);

      return response;
    } catch {
      return failure({
        kind: "Unavailable",
        message: "AWS request interrupted.",
      });
    } finally {
      if (monitor) running.delete(id);
    }
  }

  function grant(
    id: string,
    report: Access["report"],
    publish: Access["publish"] = () => {},
  ) {
    const source = enabled.get(id)?.source;

    if (!source || !url) return;
    const token = crypto.randomUUID();
    const controller = new AbortController();
    grants.set(token, { id, source, report, controller, publish });

    return {
      url,
      token,
      release: () => {
        grants.delete(token);
        controller.abort();
      },
    };
  }

  async function agent(
    token: string,
    query: AwsAgentQuery,
    signal: AbortSignal,
  ) {
    const access = grants.get(token);

    if (!access) return expired();
    const { id, source, report, controller, publish } = access;

    if (query.mode === "Read") return snapshotFor(id, query.id);

    const response = await handle(
      id,
      query.mode === "Incident"
        ? AwsAction.cases.Inspect.make({
            source,
            window: { minutes: query.minutes, end: query.end },
          })
        : AwsAction.cases.Query.make({ source, query }),
      AbortSignal.any([signal, controller.signal]),
    );

    if (!grants.has(token) && !AwsReply.guards.Error(response))
      return expired();

    if (AwsReply.guards.Incident(response)) {
      const session = enabled.get(id);

      if (!session || signal.aborted) return expired();
      const saved = { id: crypto.randomUUID(), snapshot: response.snapshot };
      // Bounded by the thread's current grant. Disconnect drops all excerpts.
      session.snapshots.unshift(saved);
      session.snapshots.length = Math.min(5, session.snapshots.length);
      publish(chart(saved.id, saved.snapshot));

      return AwsReply.cases.Incident.make(saved);
    }

    if (AwsReply.guards.Result(response)) report(response.result.summary);

    return response;
  }

  return {
    handle,
    grant,
    agent,
    start: (origin: string) => {
      url = origin + "/api/agent-aws";
    },
    prune: (ids: ReadonlySet<string>) => {
      for (const id of new Set([...enabled.keys(), ...running.keys()]))
        if (!ids.has(id)) revoke(id);
    },
  };
}

export type AwsHost = ReturnType<typeof awsHost>;
