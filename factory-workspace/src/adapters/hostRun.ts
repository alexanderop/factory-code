import type { ToolActivity } from "../../shared/activity.ts";
import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S, Stream } from "effect";
import { ReplyPreview, currentPreview } from "../../shared/streaming.ts";
import { timeline, Visibility } from "../features/activity/state.ts";
import { Action, Run } from "../../shared/contracts.ts";
import {
  factoryProgress,
  retryTarget,
  visibleStatus,
} from "../../shared/factoryRun.ts";
import { send, set } from "../app/model.ts";
import { promptEvents } from "../features/composer/bridge.ts";
import {
  localStageName,
  elapsed,
  stageHooks,
} from "../features/studio/runPath.ts";
import { diffFiles } from "../features/threads/diff.ts";
import { hostOrigin } from "./factoryHost.ts";

const isAction = S.is(
  S.Struct({
    type: S.Literal("factory.inspect"),
    key: S.String,
    version: S.Number,
    action: S.Literals(["changes", "blueprint", "yaml", "retry", "stop"]),
  }),
);

const isWatch = S.is(
  S.Struct({
    type: S.Literal("factory.watch"),
    key: S.String,
    position: S.NullOr(S.Int),
  }),
);

function projection(run: Run, tools: typeof Visibility.Type) {
  const f = run.factory;
  const progress = factoryProgress(f, run);
  const request = run.entries.findLastIndex((e) => e.kind === "request");

  const offset = Math.max(0, request);

  const positions = new Map(
    run.entries.slice(offset).map((entry, i) => [entry, offset + i]),
  );

  const details = new Map<number, ReturnType<typeof activity>>();

  function activity(start: number, end: number, status: Run["status"]) {
    const entries = run.entries
      .slice(start, end)
      .filter(
        (e, i) =>
          e.kind !== "error" || !run.entries[start + i + 1]?.factoryQuestions,
      );

    const { groups, hidden } = timeline({ entries, status }, tools);

    const rows = entries.flatMap<{
      index: number;
      kind: string;
      text: string;
      tool: ToolActivity | null;
    }>((e, i) => {
      const calls = groups.get(i);

      if (calls)
        return calls.map((tool) => ({
          index: tool.index,
          kind: "tool",
          text: tool.name,
          tool,
        }));

      if (e.tool || hidden.has(i) || !e.text || e.kind === "running") return [];

      return [
        {
          index: i,
          kind: e.intermediate ? "progress" : e.kind,
          text: e.text,
          tool: null,
        },
      ];
    });

    return rows;
  }

  const names = new Map(f.steps.map((s) => [s.id, localStageName(f, s)]));

  const routes = (edges: typeof f.start) =>
    edges.map((edge, order) => ({
      order,
      when: edge.when,
      to: names.get(edge.to) ?? edge.to,
    }));

  const files = diffFiles(run);

  const trail = progress.trail.map((visit, index) => {
    const start = positions.get(visit.start)!;
    const next = progress.trail[index + 1];
    const end = next ? positions.get(next.start)! : run.entries.length;
    const events = activity(start, end, next ? "completed" : run.status);
    details.set(start, events);
    const decision = visit.route?.decision;

    const step = f.steps.find((s) => s.id === visit.start.stage);
    const worker = f.workers.find((w) => w.id === step?.worker);
    const edge = step?.edges[0];

    const automatic =
      edge && !edge.when && edge.to === next?.start.stage ? edge : undefined;

    const artifacts = new Set(
      run.entries
        .slice(start, end)
        .flatMap((e) =>
          [
            e.card?.title,
            e.proposal?.summary,
            ...(e.kind === "result"
              ? (e.attachments?.map((a) => a.name) ?? [])
              : []),
          ].filter((name): name is string => !!name),
        ),
    );

    const agent =
      visit.result?.agent ??
      visit.start.agent ??
      (run.provider === "factory" ? worker : run);

    const latest = events.findLast(
      (e) => e.kind === "tool" || e.kind === "progress" || e.kind === "log",
    );

    const readings = run.usage?.filter(
      (row) =>
        row.request === request &&
        row.worker === worker?.id &&
        row.time >= visit.start.time &&
        row.time <= (visit.result?.time ?? next?.start.time ?? Infinity),
    );

    const tokens = readings
      ?.flatMap((row) => row.models)
      .reduce((sum, m) => sum + m.input + m.output + m.read + m.write, 0);

    return {
      attempt:
        progress.trail
          .slice(0, index)
          .filter((x) => x.start.stage === visit.start.stage).length + 1,
      started: visit.start.time,
      tokens: tokens || null,
      model: agent?.model ?? "",
      provider: agent?.provider ?? "",
      latest: (latest?.tool
        ? [latest.tool.name, latest.tool.input].join(" ")
        : (latest?.text ?? "")
      ).slice(0, 160),
      artifacts: [...artifacts],
      report: visit.result?.text.slice(0, 210) ?? "",
      rule: decision ? decision.index + 1 : automatic ? 1 : null,
      position: start,
      stage: visit.start.stage,
      state: progress.visitStatus(visit),
      duration: visit.result
        ? elapsed(visit.result.duration)
        : visit.error
          ? elapsed(Math.max(0, visit.error.time - visit.start.time))
          : "",
      route: decision
        ? (decision.when || "Always") +
          " → " +
          (names.get(decision.to) ?? decision.to)
        : automatic
          ? "Always → " + (names.get(automatic.to) ?? automatic.to)
          : (visit.route?.text ?? ""),
      note: visit.error?.text ?? visit.answer?.text ?? visit.gate?.text ?? "",
    };
  });

  const upcoming: string[] = [];

  if (run.status === "running" || run.status === "waiting") {
    const seen = new Set<string>();
    let cursor = progress.stage;

    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      const edge = cursor.edges[0];

      if (!edge || edge.when || seen.has(edge.to)) break;
      cursor = f.steps.find((s) => s.id === edge.to);

      if (cursor) upcoming.push(localStageName(f, cursor));
    }
  }

  return {
    details,
    summary: {
      upcoming,
      request: run.entries[request]?.text ?? "",
      running: run.status === "running",
      id: run.id,
      version: run.updated,
      name: f.name,
      status: visibleStatus(run),
      stage: names.get(run.stage) ?? run.stage,
      branch: run.branch,
      retry: retryTarget(run)?.kind ?? "",
      trail,
      start: routes(f.start),
      changes: files.map(({ file, added, removed }) => ({
        file,
        added,
        removed,
      })),
      stages: f.steps.map((step) => ({
        id: step.id,
        name: localStageName(f, step),
        worker: step.worker,
        prompt: step.prompt,
        instructions: f.workers.find((w) => w.id === step.worker)?.body ?? "",
        inputs: step.inputs,
        hooks: stageHooks(f, step),
        condition: step.gate?.condition ?? "",
        answers: step.gate?.answers ?? "",
        outputs: step.outputs,
        gate: step.gate?.question ?? "",
        routes: routes(step.edges),
      })),
    },
  };
}

export const hostRun = Mount.make(
  "HostRun",
  {
    args: {
      run: Run,
      disabled: S.Boolean,
      covered: S.Boolean,
      stopping: S.Boolean,
      tools: Visibility,
      preview: S.NullOr(ReplyPreview),
    },
  },
  (node: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      const parent = hostOrigin();

      if (!parent) return Component.noop;
      const key = crypto.randomUUID();
      let current = initial;

      let selected: number | null = null;
      let data = projection(initial.run, initial.tools);

      const detail = () => {
        if (selected === null) return;
        const events = data.details.get(selected);

        if (events)
          window.parent.postMessage(
            { type: "factory.detail", key, position: selected, events },
            parent,
          );
      };

      const preview = () => {
        const frame = current.preview;

        if (selected === null) return;
        window.parent.postMessage(
          {
            type: "factory.preview",
            key,
            position: selected,
            text:
              frame &&
              frame.index === selected &&
              currentPreview(current.run, frame)
                ? frame.text
                : "",
          },
          parent,
        );
      };

      const publish = (next: typeof initial, first = false) => {
        const updated =
          next.run !== current.run || next.tools !== current.tools;

        const changed =
          first ||
          updated ||
          next.disabled !== current.disabled ||
          next.covered !== current.covered ||
          next.stopping !== current.stopping;

        current = next;

        if (updated) data = projection(next.run, next.tools);

        if (changed)
          window.parent.postMessage(
            {
              type: "factory.run",
              key,
              disabled: next.disabled,
              covered: next.covered,
              stopping: next.stopping,
              ...data.summary,
            },
            parent,
          );

        if (updated) detail();
        preview();
      };

      const receive = (event: MessageEvent<unknown>) => {
        if (
          event.source !== window.parent ||
          event.origin !== parent ||
          !node.isConnected
        )
          return;

        if (isWatch(event.data) && event.data.key === key) {
          selected = event.data.position;
          detail();
          preview();

          return;
        }

        if (
          !isAction(event.data) ||
          event.data.key !== key ||
          node.closest("[inert]") ||
          current.disabled
        )
          return;
        const emit = promptEvents.get(node.ownerDocument);

        if (!emit) return;
        const { run } = current;

        switch (event.data.action) {
          case "blueprint":
            emit(set("section", "Blueprint"));
            break;
          case "yaml":
            emit(set("modal", "Factory YAML"));
            break;
          case "changes":
            emit(set("section", "Changes"));
            break;
          case "stop":
            if (
              run.status === "running" &&
              !current.stopping &&
              event.data.version === run.updated
            )
              emit(
                send(
                  Action.cases.Stop.make({
                    id: run.id,
                    turn: run.entries.findLastIndex(
                      (e) => e.kind === "request",
                    ),
                  }),
                ),
              );
            break;
          case "retry":
            if (event.data.version === run.updated && retryTarget(run))
              emit(
                send(
                  Action.cases.RetryFactory.make({
                    id: run.id,
                    version: run.updated,
                  }),
                ),
              );
            break;
        }
      };

      window.addEventListener("message", receive);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          window.removeEventListener("message", receive);
          window.parent.postMessage(
            { type: "factory.run.closed", key },
            parent,
          );
        }),
      );
      publish(initial, true);
      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => publish(next)),
      );

      return Component.noop;
    }),
);
