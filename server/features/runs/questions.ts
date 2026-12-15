import {
  stageAnswer,
  invocationFiles,
  localStages,
} from "../../../shared/stageDecisions.ts";
import { attachmentProblem } from "../../../shared/uploads.ts";
import {
  Action,
  SteeringInput,
  localFactoryReady,
  runnerTrusted,
  type Run,
} from "../../../shared/contracts.ts";
import {
  currentQuestion,
  factoryQuestion,
  formatAnswers,
  questionLabel,
  validQuestions,
  type QuestionItem,
  type QuestionSet,
} from "../../../shared/questions.ts";
import { modelOptions } from "../../../shared/models.ts";
import type { Ask, ProjectFiles, Store } from "../../ports.ts";
import { append, entry } from "./events.ts";
import { followUp, pauseQueue, requestText } from "./queue.ts";
import type { steeringService } from "./steering.ts";

import { planQuestions } from "./decisions.ts";

type Reply = NonNullable<Parameters<Ask>[1]>;

export function waitForAnswers(
  run: Run,
  pending: { stage: string; questions: readonly QuestionItem[] },
) {
  const { stage, questions: items } = pending;
  const index = run.entries.findLastIndex((e) => e.kind === "request");

  if (index < 0 || !validQuestions(items))
    throw Error("Invalid stage questions.");

  const set = {
    key: crypto.randomUUID(),
    index,
    position: run.entries.length,
    factoryStage: stage,
    blocking: true,
    items,
  };

  const name = run.factory.steps.find((s) => s.id === stage)?.label ?? stage;

  const text =
    name +
    " asked " +
    items.length +
    (items.length === 1 ? " question" : " questions");

  return append(
    run,
    { ...entry(stage, "log", text), factoryQuestions: items.length },
    {
      status: "waiting",
      stage,
      questions: [set],
    },
  );
}

function without(run: Run, key: string) {
  return {
    ...run,
    questions: run.questions?.filter((q) => q.key !== key) ?? [],
  };
}

// Read the latest durable state after the worker finishes. An early answer
// invalidates its provisional report just like an outstanding required question.
export function finishQuestions(run: Run) {
  const invocation = run.entries.findLastIndex((e) => e.kind === "running");

  const pending = run.questions?.some(
    (q) => q.index === invocation && q.stageInput === "required",
  );

  const answered = run.entries
    .slice(invocation)
    .some(
      (e) => e.stageAnswer?.required && e.stageAnswer.invocation === invocation,
    );

  const next = run.questions?.some((q) => q.stageInput === "optional")
    ? {
        ...run,
        questions: run.questions.filter((q) => q.stageInput !== "optional"),
      }
    : run;

  return {
    run: next,
    action: pending ? "wait" : answered ? "resume" : "accept",
  } as const;
}

// Only a live invocation may answer a blocking request. Async questions can
// outlive the process, but starting another turn always needs explicit intent.
export function questionService(
  store: Pick<Store, "get" | "save" | "state">,
  steering: ReturnType<typeof steeringService>,
) {
  const handlers = new Map<string, Reply>();
  const busy = new Set<string>();

  function open(id: string, signal: AbortSignal, index: number) {
    const owned = new Set<string>();
    let closed = false;

    let failure: Error | undefined;

    const register: Ask = (items, reply, optional) => {
      if (closed || signal.aborted || !validQuestions(items))
        throw Error("Invalid or expired questions.");
      const run = store.get(id);
      const key = crypto.randomUUID();
      const stage = localStages(run);

      const plan = stage
        ? planQuestions(run, items, !!reply, !!optional)
        : undefined;

      const questions = plan?.questions ?? run.questions ?? [];

      const describe = (close: () => void) => ({
        close,
        receipt: plan?.receipt ?? "Questions opened.",
      });

      if (questions.length + ((plan?.fresh ?? items).length ? 1 : 0) > 12)
        throw Error(
          "Could not accept more input. Ask at most 12 sets at once. Retry the stage with grouped questions.",
        );

      if (plan) {
        items = plan.fresh;

        if (!items.length) {
          if (plan.promoted)
            store.save(
              append(
                run,
                entry(run.stage, "log", "A pending question is now required"),
                { questions },
              ),
            );

          if (reply) {
            // Native adapters install their cancellation handler after ask returns.
            const send = reply;
            let cancelled = false;
            queueMicrotask(() => {
              if (!cancelled && !closed && !signal.aborted)
                void send(plan.restore([])).catch((error) => {
                  failure =
                    error instanceof Error
                      ? error
                      : Error("Could not return saved answers.");
                });
            });

            return describe(() => {
              cancelled = true;
            });
          }

          return describe(() => {});
        }

        if (reply && plan.reused) {
          const send = reply;
          reply = (answers) => send(plan.restore(answers));
        }
      }

      const set: QuestionSet = {
        ...(stage && !reply
          ? { stageInput: optional ? "optional" : "required" }
          : undefined),
        ...(!run.paired && !run.remote && (!stage || reply)
          ? { localNotes: true }
          : undefined),
        key,
        index,
        position: run.entries.length,
        items,
        blocking: !!reply,
      };

      if (!currentQuestion(run, set) || run.archived)
        throw Error("This turn is no longer accepting questions.");

      if (reply) {
        handlers.set(key, reply);
        owned.add(key);
      }

      store.save(
        append(
          run,
          entry(
            run.stage,
            "log",
            "Question · " + items.map(questionLabel).join("\n"),
          ),
          { questions: [...questions, set] },
        ),
      );

      return describe(() => {
        if (!owned.delete(key)) return;
        handlers.delete(key);

        if (closed || signal.aborted) return;
        const latest = store.get(id);

        if (latest.questions?.some((q) => q.key === key))
          store.save(without(latest, key));
      });
    };

    const ask: Ask = (items, reply, optional) => {
      try {
        return register(items, reply, optional);
      } catch (error) {
        // Streaming adapters can only decline a malformed event. A declined
        // required question must also invalidate the worker's final report.
        if (
          !closed &&
          !signal.aborted &&
          !optional &&
          localStages(store.get(id))
        )
          failure =
            error instanceof Error
              ? error
              : Error("Required input could not be collected.");
        throw error;
      }
    };

    return {
      ask,
      assertAccepted() {
        if (failure) throw failure;
      },
      close() {
        closed = true;

        for (const key of owned) handlers.delete(key);

        if (!owned.size || signal.aborted) return;
        const run = store.get(id);

        if (run.questions?.some((q) => owned.has(q.key)))
          store.save({
            ...run,
            questions: run.questions.filter((q) => !owned.has(q.key)),
          });
      },
    };
  }

  async function deliver(
    action: Extract<Action, { _tag: "ReplyQuestion" }>,
    verify: ProjectFiles["verifyUploads"],
    launch: (run: Run, resume?: "input") => string,
  ) {
    const { id, key, mode, answers } = action;
    const run = store.get(id);
    const set = run.questions?.find((q) => q.key === key);

    if (!set || run.archived || run.remote || run.cloud || busy.has(key))
      throw Error("Question already resolved or unavailable.");
    busy.add(key);

    try {
      const dismissal = mode === "dismiss";
      const reply = handlers.get(key);

      if (set.stageInput) {
        const waiting =
          run.status === "waiting" && run.execution?.phase === "input";

        if (
          !localStages(run) ||
          run.entries.findLastIndex((e) => e.kind === "running") !==
            set.index ||
          (!waiting && !currentQuestion(run, set)) ||
          (mode !== "reply" && !(dismissal && set.stageInput === "optional"))
        )
          throw Error("This stage is no longer accepting answers.");

        const answered = without(run, key);

        if (dismissal) {
          store.save(
            append(
              answered,
              entry(run.stage, "log", "Skipped optional questions"),
            ),
          );

          return { id };
        }

        const result = formatAnswers(set, answers);
        requestText(result.prompt, result.attachments);

        const next = append(answered, {
          ...entry(run.stage, "steer", result.prompt),
          stageAnswer: stageAnswer(set, answers),
          attachments: result.attachments,
        });

        const files = invocationFiles(next);
        const problem = attachmentProblem(files);

        if (problem) throw Error(problem);
        verify(files);

        if (waiting && !factoryQuestion(next))
          return { id: launch({ ...next, status: "running" }, "input") };
        store.save(next);

        return { id };
      }

      if (set.factoryStage) {
        if (
          factoryQuestion(run)?.key !== key ||
          run.updated !== action.version ||
          run.stage !== set.factoryStage ||
          !run.factory.sketchcastRunner ||
          run.entries.findLastIndex((e) => e.kind === "request") !== set.index
        )
          throw Error("Review the latest factory questions before answering.");

        if (dismissal) {
          store.save(
            append(
              pauseQueue(without(run, key)),
              entry(run.stage, "log", "Stopped by you."),
              { status: "cancelled" },
            ),
          );

          return { id };
        }

        if (mode !== "reply" || answers.some((a) => a.attachments.length))
          throw Error("Send text answers to this factory stage.");

        const state = store.state();
        const project = state.projects.find((p) => p.id === run.project);

        // An updated runner needs both project trust and a reply for that exact revision.
        const revision = action.runnerRevision ?? run.factory.sketchcastRunner;

        if (
          !project?.factory?.sketchcastRunner ||
          !localFactoryReady(project) ||
          !runnerTrusted(project)
        )
          throw Error("Review and enable the project runner before answering.");

        if (project.factory.sketchcastRunner !== revision)
          throw Error(
            "The blueprint changed. Review the current questions before sending.",
          );

        const { values } = formatAnswers(set, answers);

        const answered = set.items
          .map((item, i) => item.question + "\n" + values[i].join("\n"))
          .join("\n\n");

        const prompt =
          run.entries[set.index].text.trimEnd() +
          "\n\n## Answers from the owner\n\n" +
          answered;

        return {
          id: launch(
            followUp(
              { ...without(run, key), factory: project.factory },
              {
                prompt,
                provider: "factory",
                model: "",
              },
              state.providers,
            ),
          ),
        };
      }

      if (set.blocking) {
        if (
          !reply ||
          !currentQuestion(run, set) ||
          (!dismissal && mode !== "reply")
        )
          throw Error("The agent is no longer waiting for this answer.");
      } else if (dismissal) {
        store.save(without(run, key));

        return { id };
      }

      const result = dismissal ? null : formatAnswers(set, answers);

      if (result) requestText(result.prompt, result.attachments);

      if (reply) {
        if (result && localStages(run)) {
          const problem = attachmentProblem([
            ...invocationFiles(run),
            ...result.attachments,
          ]);

          if (problem) throw Error(problem);
        }

        const paths = result ? verify(result.attachments) : [];
        let fileIndex = 0;
        await reply(
          result
            ? result.values.map((values, i) => ({
                values,
                files: answers[i].attachments.map(({ name, type, size }) => ({
                  name,
                  type,
                  size,
                  path: paths[fileIndex++],
                })),
              }))
            : null,
        );
        const latest = store.get(id);

        if (handlers.get(key) !== reply || !currentQuestion(latest, set))
          throw Error(
            "The question closed during delivery. Check the conversation.",
          );
        handlers.delete(key);

        const event = result
          ? {
              ...entry(run.stage, "steer", result.prompt),
              attachments: result.attachments,
              ...(localStages(run)
                ? {
                    stageAnswer: stageAnswer(set, answers),
                  }
                : undefined),
            }
          : entry(run.stage, "log", "Dismissed question");

        store.save(append(without(latest, key), event));

        return { id };
      }

      if (!result) throw Error("Question expired.");

      const turn = {
        prompt: result.prompt,
        attachments: result.attachments,
        provider: run.provider,
        model: run.model,
        ...modelOptions(run.effort, run.speed),
      };

      if (mode === "steer" && currentQuestion(run, set))
        return await steering.deliver(
          Action.cases.Steer.make({
            id,
            token: action.token,
            revision: run.queue?.revision ?? 0,
            input: SteeringInput.cases.Draft.make(turn),
          }),
          verify,
          key,
        );

      if (
        mode !== "start" ||
        run.updated !== action.version ||
        run.pendingMerge ||
        run.status === "running" ||
        run.status === "waiting" ||
        run.provider === "example" ||
        (run.sideChat && store.get(run.sideChat.parent).archived)
      )
        throw Error("Review the current turn before starting a new one.");
      verify(result.attachments);

      return {
        id: launch(followUp(without(run, key), turn, store.state().providers)),
      };
    } finally {
      busy.delete(key);
    }
  }

  return { open, deliver };
}
