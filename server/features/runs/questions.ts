import { Action, SteeringInput, type Run } from "../../../shared/contracts.ts";
import {
  currentQuestion,
  formatAnswers,
  validQuestions,
} from "../../../shared/questions.ts";
import { effortFields } from "../../../shared/models.ts";
import type { Ask, ProjectFiles, Store } from "../../ports.ts";
import { append, entry } from "./events.ts";
import { followUp, requestText } from "./queue.ts";
import type { steeringService } from "./steering.ts";

type Reply = NonNullable<Parameters<Ask>[1]>;

function without(run: Run, key: string) {
  return {
    ...run,
    questions: run.questions?.filter((q) => q.key !== key) ?? [],
  };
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

    const ask: Ask = (items, reply) => {
      if (closed || signal.aborted || !validQuestions(items))
        throw Error("Invalid or expired questions.");
      const run = store.get(id);
      const key = crypto.randomUUID();

      const set = {
        key,
        index,
        position: run.entries.length,
        items,
        blocking: !!reply,
      };

      if (
        !currentQuestion(run, set) ||
        run.archived ||
        (run.questions?.length ?? 0) >= 12
      )
        throw Error("This turn cannot accept more questions.");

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
            "Question · " + items.map((q) => q.question).join("\n"),
          ),
          { questions: [...(run.questions ?? []), set] },
        ),
      );

      return () => {
        if (!owned.delete(key)) return;
        handlers.delete(key);

        if (closed || signal.aborted) return;
        const latest = store.get(id);

        if (latest.questions?.some((q) => q.key === key))
          store.save(without(latest, key));
      };
    };

    return {
      ask,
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
    launch: (run: Run) => string,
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
        ...effortFields(run.effort),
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
