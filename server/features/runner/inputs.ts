import type { Transfers } from "./transfers.ts";
import { explain } from "../../domain/errors.ts";
import { Schema as S } from "effect";
import { Action, SteeringInput, type Run } from "../../../shared/contracts.ts";
import {
  Attachment,
  attachmentProblem,
  type Attachments,
} from "../../../shared/uploads.ts";
import { RunnerRequest, type RunnerInput } from "../../../shared/runner.ts";
import { threadIds } from "../../../shared/context.ts";
import type { Connection, RunnerClient } from "../../ports.ts";

export function inputId(action: RunnerInput) {
  return Action.guards.Start(action) ? action.from : action.id;
}

// The only payloads forwarded to a runner are user messages and choices.
// Nested access grants would refer to the wrong workspace.
export function inputFiles(action: RunnerInput): Attachments {
  if (Action.guards.Goal(action)) {
    if (threadIds(action.prompt).length)
      throw Error("Remove local thread references before sending to a runner.");

    return [];
  }

  if (Action.guards.ReplyQuestion(action))
    return action.answers.flatMap((a) => a.attachments);

  const target = Action.guards.Queue(action)
    ? action.change
    : Action.guards.Steer(action)
      ? action.input
      : action;

  if ("prompt" in target) {
    if (target.threadAccess?.length || threadIds(target.prompt).length)
      throw Error("Remove local thread references before sending to a runner.");

    return target.attachments ?? [];
  }

  return [];
}

export function translated(
  action: RunnerInput,
  files: Attachments,
): RunnerInput {
  if (!files.length) return action;

  if (Action.guards.Start(action)) return { ...action, attachments: files };

  if (Action.guards.ReplyQuestion(action)) {
    let offset = 0;

    return {
      ...action,
      answers: action.answers.map((answer) => {
        const start = offset;
        offset += answer.attachments.length;

        return { ...answer, attachments: files.slice(start, offset) };
      }),
    };
  }

  if (Action.guards.Steer(action) && SteeringInput.guards.Draft(action.input))
    return { ...action, input: { ...action.input, attachments: files } };

  if (Action.guards.Queue(action) && "prompt" in action.change)
    return { ...action, change: { ...action.change, attachments: files } };
  throw Error("Unexpected runner attachments.");
}

const decode = S.decodeUnknownSync(Attachment);

function matches(a: Attachment, b: Attachment) {
  return a.name === b.name && a.size === b.size && a.type === b.type;
}

// Reuse a still-referenced upload when editing a queued message. Files no
// longer in history or the queue can expire on the runner.
export async function transfer(
  call: RunnerClient,
  transfers: Transfers,
  env: Connection & { name: string },
  id: string,
  project: string,
  attachments: Attachments,
  run?: Run,
) {
  const files: Attachment[] = [];
  const receipts = { ...run?.remote?.files };

  const retained = new Set(
    [...(run?.entries ?? []), ...(run?.queue?.items ?? [])].flatMap(
      (e) => e.attachments?.map((a) => a.id) ?? [],
    ),
  );

  const batch = transfers.begin(env.name + " · " + project, attachments.length);

  try {
    for (const file of attachments) {
      const known = Object.entries(receipts).find(
        ([, saved]) => saved.id === file.id && matches(file, saved),
      );

      if (known && retained.has(file.id)) {
        files.push({ ...file, id: known[0] });
        continue;
      }

      let receipt: Attachment;

      try {
        receipt = decode(
          await call(
            env,
            RunnerRequest.cases.Upload.make({ project, id, file }),
            batch.signal,
            batch.start(file, files.length + 1),
          ),
        );
      } catch (error) {
        throw Error(
          "Could not transfer " +
            file.name +
            " to the runner. " +
            explain(error).slice(0, 240),
        );
      }

      batch.signal.throwIfAborted();

      if (
        receipts[receipt.id] ||
        !matches(file, receipt) ||
        !/^[a-f0-9-]{36}$/.test(receipt.id)
      )
        throw Error("Runner returned unexpected file details.");
      receipts[receipt.id] = file;
      files.push(receipt);
    }

    return { files, receipts };
  } catch (error) {
    if (batch.signal.aborted)
      throw Error("Transfer cancelled. No message was sent.");
    throw error;
  } finally {
    batch.close();
  }
}

export function restoreFiles(
  run: Run,
  files: Readonly<Record<string, Attachment>> = {},
): Run {
  function local(items: Attachments) {
    const problem = attachmentProblem(items);

    if (problem) throw Error(problem);

    return items.map((f) => {
      const original = files[f.id];

      if (!original || !matches(f, original))
        throw Error("Runner returned an unknown file.");

      return original;
    });
  }

  const entries = run.entries.map((e) =>
    e.attachments?.length ? { ...e, attachments: local(e.attachments) } : e,
  );

  if (run.rewindDraft)
    run = {
      ...run,
      rewindDraft: {
        ...run.rewindDraft,
        attachments: local(run.rewindDraft.attachments),
      },
    };

  if (!run.queue) return { ...run, entries };

  const items = run.queue.items.map((t) =>
    t.attachments?.length ? { ...t, attachments: local(t.attachments) } : t,
  );

  return { ...run, entries, queue: { ...run.queue, items } };
}
