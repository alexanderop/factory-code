import {
  applyRoutePolicy,
  gateQuestion,
  reviewingReplies,
  questionGuidance,
  stageWorker,
  stageGuidance,
  stageReport,
  stageRoute,
} from "../../domain/pstack.ts";
import {
  decisionContext,
  localStages,
} from "../../../shared/stageDecisions.ts";
import { runnerTrusted } from "../../../shared/contracts.ts";
import {
  currentTurn,
  isBlockedStage,
  maxFactorySteps,
} from "../../../shared/factoryRun.ts";
import { sessionUsage } from "../../domain/sessionUsage.ts";
import { beginGoal, pauseGoal, reportGoal } from "./goals.ts";
import { prepareSummary } from "../../domain/compaction.ts";
import { permissionService } from "./permissions.ts";
import { hostsPermissions } from "../../../shared/permissions.ts";
import {
  finishQuestions,
  questionService,
  waitForAnswers,
} from "./questions.ts";
import { steeringService } from "./steering.ts";
import { replyStreams } from "./streaming.ts";
import { modelOptions } from "../../../shared/models.ts";
import type { Detail } from "../../../shared/activity.ts";
import { occupant } from "../../../shared/forks.ts";
import { canWatch, watching } from "../../../shared/watches.ts";
import { forget } from "./watch.ts";
import type { AgentPull } from "../../../shared/pulls.ts";
import { pullKey, hasPull } from "../../../shared/linkedPulls.ts";
import { parseIssue } from "../../../shared/issues.ts";
import { changeIssue, captureIssue } from "./linkedIssues.ts";
import { linkPull } from "./linkedPulls.ts";
import { capture } from "./checkpoints.ts";
import { transcripts } from "./context.ts";
import {
  Cause,
  Effect,
  Option,
  Fiber,
  Predicate,
  Schema,
  type Scope,
} from "effect";
import type {
  HtmlCard,
  Proposal,
  Run,
  Edge,
  Worker,
} from "../../../shared/contracts.ts";
import { append, entry } from "./events.ts";
import { consume, pauseQueue } from "./queue.ts";
import { checked } from "../../domain/cards.ts";
import { explain } from "../../domain/errors.ts";
import { withHooks } from "./hooks.ts";
import type { Store, Execution } from "../../ports.ts";

import { checkpoint, continuation, evidence, type Resume } from "./recovery.ts";

const parseSelection = Schema.decodeOption(
  Schema.fromJsonString(Schema.Array(Schema.Int)),
);

import { WorkerError, activity, dispatch } from "./workflow.ts";

export function execution(
  store: Pick<Store, "get" | "save" | "state" | "designBook">,
  scope: Scope.Scope,
  workers: Execution,
  publishing?: ReadonlySet<string>,
  { streams, steering, permissions } = {
    permissions: permissionService(store),
    streams: replyStreams(),
    steering: steeringService(store),
  },
) {
  const {
    invoke,
    demo,
    changes,
    snapshot,
    available,
    summaryOptions,
    sketchcast,
    hookSnapshot,
  } = workers;

  const questions = questionService(store, steering);

  const active = new Map<string, () => void>();

  const call = <T>(task: (signal: AbortSignal) => Promise<T>) =>
    Effect.tryPromise({
      try: task,
      catch: (e) => new WorkerError({ message: explain(e) }),
    });

  const execute = Effect.fn("Factory.execute")(function* (
    id: string,
    resuming: Resume,
  ) {
    let run = store.get(id);

    if (run.status !== "running") return;

    if (available && !available(run))
      return yield* Effect.fail(
        new WorkerError({ message: "Workspace folder unavailable." }),
      );
    const { factory } = run;

    const summarizing = !!run.entries.findLast((e) => e.kind === "request")
      ?.compactRequest;

    const target =
      run.design === "global"
        ? store.state().defaults.root
        : run.inPlace
          ? run.cwd
          : store.state().projects.find((p) => p.id === run.project)!.path;

    const reportActivity = (
      line: string,
      card?: HtmlCard,
      proposal?: Proposal,
      pull?: AgentPull,
      detail?: Detail,
    ) => {
      const current = store.get(id);

      if (current.status !== "running") return;

      if (pull) {
        const ref = { repo: pull.repo, number: pull.number };
        const key = pullKey(ref);

        if (current.pullLinks?.dismissed.includes(key)) return;
        const linked = hasPull(current, ref);
        const active = watching(current).some((w) => pullKey(w) === key);

        if (pull.watch === "stop") {
          if (!active) return;
          run = append(forget(current, ref), {
            ...entry(current.stage, "log", "Agent stopped watching"),
            pull: ref,
          });
        } else if (pull.watch === "request") {
          if (active || !canWatch(current)) return;
          run = append(linked ? current : linkPull(current, ref, true), {
            ...entry(current.stage, "log", "Agent suggested watching"),
            pull: ref,
            watchOffer: true,
          });
        } else {
          if (linked) return;
          run = append(linkPull(current, ref, true), {
            ...entry(current.stage, "log", line),
            pull: ref,
          });
        }

        store.save(run);

        return;
      }

      run = append(
        current,
        proposal
          ? { ...entry(current.stage, "proposal", proposal.summary), proposal }
          : card
            ? {
                ...entry(current.stage, "html", card.title),
                card: checked(card),
              }
            : { ...entry(current.stage, "log", line), ...detail },
      );
      store.save(run);
    };

    // A worker can report before forkIn returns. Limit progress to this
    // invocation so late callbacks cannot write into the next stage.
    let compacted = false;
    let history: Pick<Run["entries"][number], "handoff" | "session"> = {};

    // Commit the provider result before parsing a decision, computing a diff
    // or opening a gate. A crash in any of those steps reuses this receipt.
    function record(text: string) {
      const latest = store.get(id);
      const cursor = latest.execution;

      if (
        !cursor ||
        latest.status !== "running" ||
        cursor.position !== run.execution?.position
      )
        return;

      const receipt =
        cursor.phase === "worker" ? { text, ...history } : { text };

      store.save({
        ...latest,
        execution: { ...cursor, receipt, point: evidence(latest, workers) },
      });
    }

    function reportHook(
      text: string,
      hookStatus: NonNullable<Run["entries"][number]["hookStatus"]>,
    ) {
      const current = store.get(id);

      if (current.status !== "running") return;
      run = append(current, {
        ...entry(current.stage, "log", text),
        hookStatus,
      });
      store.save(run);
    }

    function invokeWorker(
      worker: Worker,
      task: string,
      signal: AbortSignal,
      show = false,
    ) {
      return withHooks(
        stageWorker(run, worker),
        hookSnapshot && (() => hookSnapshot(run)),
        reportHook,
        () => invokeAgent(worker, task, signal, show),
      );
    }

    async function invokeAgent(
      worker: Worker,
      task: string,
      signal: AbortSignal,
      show = false,
    ) {
      const allowed = store.state().managedModes;

      if (
        allowed &&
        !allowed.includes(
          run.design ? "standard" : (run.permission ?? "standard"),
        )
      )
        throw Error("This permission mode is disabled by managed policy.");

      const invocation = run.entries.findLastIndex((e) => e.kind === "running");
      const pending = show ? streams.open(id, invocation) : undefined;

      const controls = show ? steering.open(id, signal) : undefined;

      // Older clients cannot return answers to a hosted worker.
      const prompts =
        show &&
        !reviewingReplies(run) &&
        !run.cloud &&
        !run.remote &&
        (!id.startsWith("remote-") || run.paired)
          ? questions.open(id, signal, invocation)
          : undefined;

      const approvals =
        !summarizing &&
        hostsPermissions(run) &&
        run.permission &&
        run.permission !== "standard"
          ? permissions.open(
              id,
              signal,
              worker.id,
              run.provider === "factory" ? worker.provider : run.provider,
            )
          : undefined;

      const models = run.paired ?? store.state().models;
      let reporting = true;
      let recorded = false;
      const initialWatches = watching(run);

      try {
        const report = await invoke(
          run,
          worker,
          task,
          signal,
          (line, card, proposal, pull, detail, issue) => {
            if (!reporting || signal.aborted) return;

            if (issue && !summarizing) {
              const current = store.get(id);
              const ref = parseIssue(issue.url);

              if (
                !ref ||
                current.status !== "running" ||
                current.issueLinks?.dismissed.includes(ref.url)
              )
                return;
              const next = changeIssue(current, ref.url, "agent");

              const linked = next.issueLinks?.items.some(
                (i) => i.url === ref.url,
              );

              if (!linked) return;

              if (issue.snapshot) {
                run = captureIssue(next, ref, issue.snapshot, "agent");
                store.save(run, { url: ref.url, snapshot: issue.snapshot });
              } else if (next !== current) {
                run = next;
                store.save(run);
              }

              return;
            }

            if (detail?.nativeTurn) {
              const current = store.get(id);
              const saved = current.nativeSession;

              if (
                !saved ||
                saved.request !==
                  current.entries.findLastIndex((e) => e.kind === "request")
              )
                return;

              const points = [
                ...(saved.points ?? []).filter(
                  (p) => p.request !== saved.request,
                ),
                { request: saved.request, turn: detail.nativeTurn },
              ];

              run = { ...current, nativeSession: { ...saved, points } };
              store.save(run);

              return;
            }

            if (detail?.nativeId && detail.session) {
              if (
                !show ||
                (run.provider !== "codex" && run.provider !== "claude-code")
              )
                return;
              const current = store.get(id);

              if (current.status !== "running") return;

              const request = current.entries.findLastIndex(
                (e) => e.kind === "request",
              );

              const goalToken =
                current.goal?.turn === request ? current.goal.token : "";

              history = { ...history, session: detail.session };
              run = {
                ...current,
                nativeSession: {
                  id: detail.nativeId,
                  account: detail.account ?? "",
                  points:
                    detail.session === "resumed" || detail.session === "forked"
                      ? (current.nativeSession?.points ?? [])
                      : [],
                  totals:
                    detail.session === "resumed"
                      ? (current.nativeSession?.totals ?? [])
                      : [],
                  owner: id,
                  request,
                  goalToken,
                  project: current.project,
                  workspace: current.workspaceVersion ?? "",
                  provider: run.provider,
                  permission: current.permission ?? "standard",
                },
              };
              store.save(run);

              return;
            }

            if (detail?.goal) {
              run = reportGoal(store.get(id), detail.goal);
              store.save(run);

              return;
            }

            if (detail?.handoff) {
              if (show) history = { ...history, handoff: detail.handoff };

              return;
            }

            if (detail?.context) {
              pending?.measure(detail.context);

              return;
            }

            if (detail?.preview) {
              pending?.publish(detail.preview);

              return;
            }

            if (detail?.usage) {
              const current = store.get(id);

              if (recorded || current.status !== "running") return;
              recorded = true;
              const agent = current.provider === "factory" ? worker : current;
              const time = Date.now();

              const request = current.entries.findLastIndex(
                (e) => e.kind === "request",
              );

              const saved = current.nativeSession;

              const cumulative =
                saved?.provider === "claude-code" && saved.request === request;

              const tokens = cumulative
                ? sessionUsage(detail.usage.models, saved.totals)
                : detail.usage.models;

              const reading = {
                ...detail.usage,
                selectedModel: agent.model.slice(0, 200),
                provider: agent.provider,
                worker: worker.id,
                project: current.project,
                time,
                request,
                models: tokens.map((row) => ({
                  ...row,
                  model: row.model || agent.model.slice(0, 200),
                })),
              };

              run = {
                ...current,
                nativeSession: cumulative
                  ? { ...saved, totals: detail.usage.models }
                  : (saved ?? null),
                usage: [...(current.usage ?? []), reading],
                updated: Math.max(current.updated + 1, time),
              };
              store.save(run);

              return;
            }

            if (
              pull?.watch === "stop" &&
              !initialWatches.some(
                (w) =>
                  pullKey(w) === pullKey(pull) &&
                  watching(store.get(id)).some((now) => now.token === w.token),
              )
            )
              return;

            if (!summarizing)
              reportActivity(line, card, proposal, pull, detail);
          },
          target,
          undefined,
          transcripts(store.state().runs, run),
          {
            started(pid) {
              if (signal.aborted || !reporting) return;
              const latest = store.get(id);

              if (latest.status === "running" && latest.execution)
                store.save({
                  ...latest,
                  execution: { ...latest.execution, pid },
                });
            },
            summarizing,
            ...(summarizing &&
            models.nativeSessions &&
            store.state().daily?.nativeCompact
              ? {
                  onCompacted: () => {
                    compacted = true;
                  },
                }
              : undefined),
            permission: approvals?.request,
            designBook:
              !summarizing && !run.design && !run.remote && !run.cloud
                ? store.designBook(run.project)
                : undefined,
            handoffDetails: !!store.state().threadSettings.handoffDetails,
            nativeSessions: show && !!models.nativeSessions,
            streamCodex: !!models.streamCodex,
            steerClaude: !!models.steerClaude,
            ready: controls?.ready,
            ask: prompts?.ask,
          },
        );

        prompts?.assertAccepted();

        return report;
      } catch (error) {
        if (pending && !signal.aborted) {
          const current = store.get(id);
          const saved = streams.interrupted(current);

          if (saved !== current) store.save(saved);
        }

        throw error;
      } finally {
        approvals?.close();
        prompts?.close();
        controls?.close();
        pending?.close();
        reporting = false;
      }
    }

    const foreman = factory.workers.find((w) => w.role === "foreman")!;

    function finishTurn() {
      if (isBlockedStage(factory, run.stage)) run = pauseQueue(run);
      const next = consume(pauseGoal(run), store.state().providers);

      if (next?.status === "running") {
        store.save(
          checkpoint(
            capture(beginGoal(next), snapshot, "before"),
            "ready",
            workers,
          ),
        );

        return true;
      }

      store.save(
        next ?? {
          ...pauseGoal(run),
          execution: null,
          status: "completed",
          updated: Math.max(run.updated + 1, Date.now()),
        },
      );

      return false;
    }

    if (factory.sketchcastRunner) {
      const state = store.state();
      const p = state.projects.find((p) => p.id === run.project);

      if (
        !sketchcast ||
        !p ||
        !runnerTrusted(p) ||
        p.factory?.sketchcastRunner !== factory.sketchcastRunner ||
        run.remote ||
        run.paired ||
        run.cloud ||
        run.inPlace ||
        run.id.startsWith("remote-") ||
        run.provider !== "factory" ||
        run.permission !== "standard" ||
        (state.managedModes && !state.managedModes.includes("full"))
      )
        return yield* Effect.fail(
          new WorkerError({
            message:
              "This project runner is unavailable or changed. Review it in a new local factory thread.",
          }),
        );

      const report: Parameters<typeof sketchcast>[3] = (
        kind,
        stage,
        text,
        plan,
      ) => {
        let current = store.get(id);

        if (current.status !== "running") return;

        if (kind === "running" && current.stage && current.stage !== stage) {
          const edges =
            factory.steps.find((s) => s.id === current.stage)?.edges ?? [];

          const index = edges.findIndex((e) => e.to === stage);

          if (index >= 0)
            current = append(current, {
              ...entry(
                current.stage,
                "route",
                current.stage + " → " + stage + " · " + edges[index].when,
              ),
              decision: { index, ...edges[index] },
            });
        }

        const start =
          kind === "result"
            ? currentTurn(current).findLast(
                (e) => e.kind === "running" && e.stage === stage,
              )
            : undefined;

        run = append(
          current,
          plan
            ? { ...entry(stage, "log", text), factoryPlan: plan }
            : kind === "hook"
              ? { ...entry(stage, "log", text), hookStatus: "configured" }
              : entry(stage, kind, text, start ? Date.now() - start.time : 0),
          kind === "running" ? { stage } : {},
        );
        store.save(run);
      };

      const message = yield* call((signal) =>
        sketchcast(run, p.path, signal, report),
      );

      if (!Predicate.isString(message)) {
        store.save(
          waitForAnswers(capture(store.get(id), snapshot, "after"), message),
        );

        return;
      }

      report("result", "ship", message);
      run = capture(
        { ...store.get(id), diff: changes(run) },
        snapshot,
        "after",
      );

      return finishTurn();
    }

    if (summarizing) {
      const options = summaryOptions?.(
        run,
        foreman,
        !!store.state().threadSettings.handoffDetails,
      );

      const plan = prepareSummary(
        run,
        foreman,
        options?.budget ?? 64000,
        options?.details ?? false,
      );

      if (!plan) {
        run = append(run, entry("", "log", "No new conversation to compact."));

        return finishTurn();
      }

      const started = Date.now();
      const worker = { ...foreman, id: "compact" };

      const output = yield* call((signal) =>
        invokeWorker(worker, plan.prompt, signal),
      );

      if (compacted) {
        const current = store.get(id);
        const saved = current.nativeSession;

        if (!saved) throw Error("Session changed during compaction.");
        run = append(
          current,
          {
            ...entry(
              "",
              "result",
              "Provider compacted the saved session.",
              Date.now() - started,
            ),
            session: "resumed",
          },
          {
            nativeSession: {
              ...saved,
              request: current.entries.findLastIndex(
                (e) => e.kind === "request",
              ),
            },
          },
        );

        return finishTurn();
      }

      const result = yield* Effect.try({
        try: () => plan.finish(output),
        catch: (e) => new WorkerError({ message: explain(e) }),
      });

      run = append(store.get(id), {
        ...entry("", "log", result.text, Date.now() - started),
        compaction: result.compaction,
      });

      return finishTurn();
    }

    const priorStage = factory.steps.find((s) => s.id === run.stage);

    let routes: readonly Edge[] =
      resuming === "worker" || resuming === "input" || resuming === "continue"
        ? [{ to: run.stage, when: "" }]
        : resuming && resuming !== "ready" && priorStage
          ? priorStage.edges
          : factory.start;

    if (resuming === "selected") {
      const saved =
        run.execution && run.entries[run.execution.position]?.decision;

      const selected = saved && routes[saved.index];

      if (
        !selected ||
        !saved ||
        selected.to !== saved.to ||
        selected.when !== saved.when
      )
        return yield* Effect.fail(
          new WorkerError({
            message: "Saved route no longer matches the workflow.",
          }),
        );
      routes = [{ to: selected.to, when: "" }];
    }

    let attempts = currentTurn(run).filter((e) => e.kind === "running").length;

    while (true) {
      let edge = routes[0];

      if (routes.some((e) => e.when)) {
        const source = factory.steps.find((s) => s.id === run.stage);
        const gate = source?.gate;

        let selected = run.execution?.receipt
          ? undefined
          : stageRoute(run, source);

        if (selected === undefined) {
          if (!run.execution?.receipt) {
            run = append(run, {
              ...entry(
                run.stage,
                "log",
                "Evaluating routes from " + (run.stage || "start"),
              ),
              factoryOperation: "route",
            });
            run = checkpoint(run, "routing", workers);
            store.save(run);
          }

          const choice = yield* activity(
            run,
            "route",
            call((signal) =>
              invokeWorker(
                foreman,
                [
                  "Evaluate the outgoing conditions for " +
                    (run.stage || "start") +
                    " in order, using the request, latest stage result and any gate answer. Do not execute tasks or modify files.",
                  gate?.name
                    ? "The latest human answer is for gate " + gate.name + "."
                    : "",
                  "Return ONLY a JSON array of matching route numbers. The earliest match wins. Use [] if none match. For example, [2] means the second route.",
                  ...routes.map(
                    (e, i) => i + 1 + ". " + e.to + " when " + e.when,
                  ),
                ]
                  .filter(Boolean)
                  .join("\n"),
                signal,
              ),
            ),
            record,
          );

          run = store.get(id);
          const matches = parseSelection(choice);

          if (
            Option.isNone(matches) ||
            !matches.value.every((n) => n >= 1 && n <= routes.length)
          )
            return yield* Effect.fail(
              new WorkerError({
                message:
                  "Invalid route selection at " +
                  (run.stage || "start") +
                  ": " +
                  choice.slice(0, 200),
              }),
            );
          selected = routes.findIndex((_, i) => matches.value.includes(i + 1));
        }

        const index = applyRoutePolicy(run, source, selected);

        if (!routes[index]) {
          if (factory.builtIn && source) {
            // Re-evaluating the same unusable evidence cannot fix the report.
            // Make an explicit retry target the reporting stage.
            run = append(run, {
              ...entry(source.id, "log", "Stage report needs correction"),
              factoryOperation: "worker",
            });
            store.save(run);
          }

          return yield* Effect.fail(
            new WorkerError({
              message: factory.builtIn
                ? "The " +
                  (source?.label ?? "Intake") +
                  " report had no usable outcome. A routing retry could not resolve it. Review the evidence and retry the stage."
                : "No route matched at " +
                  (run.stage || "start") +
                  ". Check the ordered conditions.",
            }),
          );
        }

        edge = routes[index];
        run = append(run, {
          ...entry(
            run.stage,
            "route",
            (run.stage || "start") + " → " + edge.to + " · " + edge.when,
          ),
          decision: { index, ...edge },
        });
        run = checkpoint(run, "selected", workers);
        store.save(run);
      }

      if (edge.to === "end") {
        run = capture(run, snapshot, "after");

        return finishTurn();
      }

      const savedReport =
        resuming === "continue" ? run.execution?.receipt : undefined;

      if (!savedReport && attempts >= maxFactorySteps)
        return yield* Effect.fail(
          new WorkerError({
            message: "Reached 32 transitions. Check the blueprint for a loop.",
          }),
        );
      const step = factory.steps.find((s) => s.id === edge.to)!;
      const worker = factory.workers.find((w) => w.id === step.worker)!;

      if (!savedReport) {
        attempts++;
        const startedEntry = entry(step.id, "running", worker.id);
        run = append(
          run,
          factory.path
            ? { ...startedEntry, factoryOperation: "worker" }
            : startedEntry,
          { stage: step.id },
        );
        run = checkpoint(run, "worker", workers, resuming === "continue");
        store.save(run);
      }

      const started =
        savedReport && run.execution
          ? run.entries[run.execution.position].time
          : Date.now();

      const task = [
        factory.path &&
          [
            "Local factory " +
              JSON.stringify(factory.name) +
              " · stage " +
              step.id +
              " · worker " +
              worker.id +
              " · attempt " +
              attempts +
              " in this request.",
            "Handle this stage only. Return your result to Factory Code. The runner owns routing and human approvals.",
            !reviewingReplies(run) &&
              "When you need a decision, ask the user through the question tool. Offer a recommendation with a reason when useful and allow a written answer.",
            step.gate &&
              "After this stage, wait for a human decision at gate " +
                (step.gate.name || "approval") +
                ". Never approve on the user's behalf.",
            resuming === "worker" &&
              "This is a manual retry. Check the worktree for partial changes before repeating any action.",
          ]
            .filter(Boolean)
            .join(" "),
        localStages(run) && questionGuidance(run),
        resuming === "input" &&
          "Continue this same stage with the user's answers below. Inspect existing work first and do not repeat completed actions.",
        decisionContext(run),
        step.prompt,
        resuming === "continue" && continuation,
        step.inputs && "Inputs: " + step.inputs,
        step.outputs && "Report: " + step.outputs,
        stageGuidance(run, step),
      ]
        .filter(Boolean)
        .join("\n");

      history = {};

      if (savedReport?.session) history = { session: savedReport.session };

      if (savedReport?.handoff)
        history = { ...history, handoff: savedReport.handoff };

      const report = yield* activity(
        run,
        "worker",
        call((signal) =>
          run.provider === "example"
            ? withHooks(
                worker,
                hookSnapshot && (() => hookSnapshot(run)),
                reportHook,
                () =>
                  demo?.(run, step, signal) ??
                  Promise.reject(
                    Error("This offline workflow is unavailable."),
                  ),
              )
            : invokeWorker(worker, task, signal, true),
        ),
        record,
      );

      const boundary = finishQuestions(store.get(id));
      run = boundary.run;

      if (boundary.action !== "accept") {
        const waiting = boundary.action === "wait";
        run = checkpoint(
          append(
            run,
            entry(
              step.id,
              "log",
              waiting
                ? "Waiting for your decisions"
                : "Continuing with your answers",
            ),
            {
              status: waiting ? "waiting" : "running",
              diff: changes(run),
            },
          ),
          "input",
          workers,
        );
        store.save(run);

        if (waiting) return;
        routes = [{ to: step.id, when: "" }];
        resuming = "input";
        continue;
      }

      if (!report.trim())
        return yield* Effect.fail(
          new WorkerError({ message: "The worker returned no report." }),
        );
      const parsed = stageReport(run, step, report);

      if ("error" in parsed && parsed.error)
        return yield* Effect.fail(new WorkerError({ message: parsed.error }));
      run = append(
        run,
        {
          ...entry(step.id, "result", report, Date.now() - started),
          ...parsed,
          ...history,
          agent:
            run.provider === "factory"
              ? { provider: worker.provider, model: worker.model }
              : {
                  provider: run.provider,
                  model: run.model,
                  ...modelOptions(run.effort, run.speed),
                },
        },
        { diff: changes(run) },
      );

      if (step.gate) {
        const waiting = append(
          capture(run, snapshot, "after"),
          entry(step.id, "gate", gateQuestion(run, step)),
          { status: "waiting" },
        );

        store.save(checkpoint(waiting, "gate", workers));

        return;
      }

      run = checkpoint(run, "result", workers);
      store.save(run);
      routes = step.edges;
      resuming = false;
    }
  });

  type Setup = (run: Run, signal: AbortSignal) => Promise<void>;

  const drain = Effect.fn("Factory.drain")(function* (
    id: string,
    resume: Resume,
    setup?: Setup,
  ) {
    if (setup) {
      yield* Effect.tryPromise({
        try: (signal) => setup(store.get(id), signal),
        catch: (e) => new WorkerError({ message: explain(e) }),
      });
      store.save(checkpoint(store.get(id), "ready", workers));
    }

    let resuming = resume;

    while (yield* execute(id, resuming)) resuming = false;
  });

  function launch(run: Run, resume: Resume = false, setup?: Setup) {
    if (run.missing)
      throw Error("Restore or replace the missing folder first.");

    if (occupant(store.state().runs, run, publishing, true))
      throw Error(
        "Another thread is using this folder. Wait for it to finish.",
      );

    const prepared = resume
      ? run
      : checkpoint(
          capture(beginGoal(run), snapshot, "before"),
          setup ? "setup" : "ready",
          workers,
        );

    store.save(prepared);

    let stopped = false;

    const work = dispatch(prepared, drain(run.id, resume, setup)).pipe(
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          if (stopped || Cause.hasInterruptsOnly(cause)) return;
          const latest = store.get(run.id);

          if (latest.status !== "running") return;

          if (available && !available(latest)) {
            store.save(
              append(
                pauseQueue(pauseGoal(latest)),
                entry(
                  latest.stage,
                  "error",
                  "Workspace folder unavailable. Restore it or choose another folder to continue.",
                ),
                { status: "failed", missing: true },
              ),
            );

            return;
          }

          let diff = latest.diff;

          try {
            diff = changes(latest);
          } catch {}

          store.save(
            append(
              pauseQueue(pauseGoal(capture(latest, snapshot, "after"))),
              entry(
                latest.stage,
                "error",
                explain(Cause.squash(cause)).slice(0, 2400),
              ),
              { status: "failed", diff },
            ),
          );
        }),
      ),
    );

    const fiber = Effect.runSync(Effect.forkIn(work, scope));

    const stop = () => {
      stopped = true;
      Effect.runFork(Fiber.interrupt(fiber));
    };

    active.set(run.id, stop);
    fiber.addObserver(() => {
      if (active.get(run.id) === stop) active.delete(run.id);
    });

    return run.id;
  }

  function interrupt(id: string) {
    active.get(id)?.();
  }

  return { launch, interrupt, streams, steering, questions, permissions };
}
