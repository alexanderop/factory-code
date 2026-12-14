import {
  canClear,
  clearCommand,
  compactCommand,
} from "../../../shared/sessions.ts";
import { canResume, resumeGoal, checkObjective } from "./goals.ts";
import { promptSummary } from "../../../shared/context.ts";
import { unused } from "../../../shared/sideChats.ts";
import { resumeThread } from "../../domain/triage.ts";
import {
  checkChoice,
  modelOptions,
  effortLabel,
} from "../../../shared/models.ts";
import {
  QueueChange,
  emptyQueue,
  type Action,
  type Run,
  type QueuedTurn,
  type Provider,
  promptLimit,
} from "../../../shared/contracts.ts";
import type { Attachments } from "../../../shared/uploads.ts";
import { detectIssues } from "./linkedIssues.ts";
import { append, entry } from "./events.ts";

type Turn = Pick<
  QueuedTurn,
  | "provider"
  | "model"
  | "effort"
  | "speed"
  | "prompt"
  | "attachments"
  | "threadAccess"
  | "resumeToken"
>;

export function requestEntry(
  text: string,
  attachments?: Attachments,
  threadAccess?: readonly string[],
) {
  const message = entry("", "request", text);

  const record = threadAccess?.length ? { ...message, threadAccess } : message;

  return attachments?.length ? { ...record, attachments } : record;
}

export function requestText(prompt: string, attachments?: Attachments) {
  if (!prompt.trim() && attachments?.length) return "See attached files.";

  if (!prompt.trim() || prompt.length > promptLimit)
    throw Error("Enter a request up to 120,000 characters.");

  return prompt;
}

function checkProvider(
  prev: Run,
  provider: Provider,
  providers: readonly string[],
) {
  if (provider === "example" || (provider === "factory" && !prev.factory.path))
    throw Error("Choose an agent for this thread.");

  const required =
    provider === "factory"
      ? prev.factory.workers.map((w) => w.provider)
      : [provider];

  for (const name of required)
    if (!providers.includes(name)) throw Error("Missing CLI for " + name);
}

export function followUp(
  prev: Run,
  turn: Turn,
  providers: readonly string[],
  source: "user" | "watch" = "user",
): Run {
  checkProvider(prev, turn.provider, providers);
  checkChoice(turn);

  const compact =
    source === "user" &&
    compactCommand(turn.prompt) &&
    !turn.attachments?.length;

  if (compact && (!canClear(prev) || prev.pendingMerge))
    throw Error(
      "Choose an available conversation without pending fork context.",
    );

  const changed =
    prev.provider !== turn.provider ||
    prev.model !== turn.model ||
    (prev.speed ?? "") !== (turn.speed ?? "") ||
    (prev.effort ?? "") !== (turn.effort ?? "");

  const previous = changed
    ? append(
        prev,
        entry(
          "",
          "log",
          "Switched to " +
            turn.provider +
            (turn.model ? " · " + turn.model : "") +
            (turn.speed === "priority" ? " · Fast" : "") +
            (turn.effort ? " · " + effortLabel(turn.effort) : ""),
        ),
      )
    : prev;

  const message = requestEntry(
    turn.resumeToken
      ? "Resume the existing goal."
      : requestText(turn.prompt, turn.attachments),
    turn.attachments,
    turn.threadAccess,
  );

  const merged = source === "user" && previous.pendingMerge;
  const next = merged ? { ...previous, pendingMerge: null } : previous;

  const request = append(
    source === "watch" ? next : detectIssues(resumeThread(next), message.text),
    compact
      ? { ...message, compactRequest: true }
      : merged
        ? { ...message, merged }
        : source === "watch"
          ? { ...message, watchTurn: true }
          : message,
    {
      rewindDraft: null,
      title:
        unused(prev) && prev.title === "Side chat"
          ? promptSummary(
              message.text
                .trim()
                .split("\n")
                .find((line) => !line.startsWith(">") && line.trim()) ??
                message.text,
            ).slice(0, 64) || "Side chat"
          : prev.title,
      provider: turn.provider,
      model: turn.model,
      effort: turn.effort ?? "",
      speed: turn.speed ?? "",
      status: "running",
      archived: false,
      stage: "",
    },
  );

  return turn.resumeToken ? resumeGoal(request, turn.resumeToken) : request;
}

export function pauseQueue(run: Run): Run {
  const q = run.queue;

  if (!q?.items.length || q.paused) return run;

  return { ...run, queue: { ...q, paused: true, revision: q.revision + 1 } };
}

export function newSession(run: Run) {
  if (!canClear(run) || run.pendingMerge)
    throw Error("Choose a local conversation without pending fork context.");

  if (run.entries.at(-1)?.newSession) return run;

  return append(
    resumeThread(run),
    { ...entry("", "log", "New session"), newSession: true },
    {
      status: "completed",
      stage: "",
      questions: [],
      rewindDraft: null,
      goal: null,
      nativeSession: null,
    },
  );
}

function isClear(turn: Pick<Turn, "prompt" | "attachments">) {
  return clearCommand(turn.prompt) && !turn.attachments?.length;
}

// Persist the removal and the new request together in the same store.save.
export function consume(run: Run, providers: readonly string[]) {
  const q = run.queue;

  if (!q?.items.length || q.paused) return;
  let current = run;

  for (const [index, turn] of q.items.entries()) {
    if (turn.resumeToken && !canResume(current, turn.resumeToken)) {
      current = append(
        current,
        entry("", "log", "Skipped a queued resume because the goal changed."),
        { status: "completed" },
      );
    } else if (isClear(turn)) current = newSession(current);
    else
      return followUp(
        {
          ...current,
          queue: {
            items: q.items.slice(index + 1),
            revision: q.revision + 1,
            paused: false,
          },
        },
        turn,
        providers,
      );
  }

  return { ...current, queue: { ...emptyQueue, revision: q.revision + 1 } };
}

export function changeQueue(
  run: Run,
  action: Extract<Action, { _tag: "Queue" }>,
  providers: readonly string[],
) {
  if (run.archived || run.remote || run.cloud || run.provider === "example")
    throw Error("Choose an active local agent thread.");
  const queue = run.queue ?? emptyQueue;

  if (action.revision !== queue.revision)
    throw Error("The queue changed. Check the latest messages and try again.");
  const { change } = action;
  const items = queue.items.slice();

  const index =
    "item" in change ? items.findIndex((i) => i.id === change.item) : -1;

  if ("item" in change && index < 0)
    throw Error("This message is no longer queued.");
  const active = run.status === "running" || run.status === "waiting";

  let immediate: QueuedTurn | undefined;
  let paused = queue.paused;
  QueueChange.match(change, {
    Now: () => {
      if (active)
        throw Error("A turn is already active. Review the current queue.");
      [immediate] = items.splice(index, 1);
      paused = paused && !!items.length;
    },
    Add: ({
      prompt,
      provider,
      model,
      effort,
      speed,
      attachments = [],
      threadAccess = [],
      resumeToken,
    }) => {
      if (!active && !items.length)
        throw Error("The turn finished. Review and send your draft.");
      checkProvider(run, provider, providers);

      if (resumeToken) {
        if (
          !active ||
          provider !== "codex" ||
          prompt !== "/goal resume" ||
          attachments.length ||
          threadAccess.length ||
          !canResume(run, resumeToken) ||
          items.some((item) => item.resumeToken === resumeToken)
        )
          throw Error("Choose a paused Codex goal that is not already queued.");
      } else checkObjective(prompt, provider);
      checkChoice({ provider, model, ...modelOptions(effort, speed) });

      const item = {
        id: crypto.randomUUID(),
        prompt: requestText(prompt, attachments),
        attachments,
        threadAccess,
        provider,
        model,
        ...modelOptions(effort, speed),
      };

      items.push(resumeToken ? { ...item, resumeToken } : item);
    },
    Edit: ({
      prompt,
      attachments = items[index].attachments ?? [],
      threadAccess = [],
    }) => {
      if (items[index].resumeToken)
        throw Error("Remove the queued resume before replacing it.");
      checkObjective(prompt, items[index].provider);
      items[index] = {
        ...items[index],
        prompt: requestText(prompt, attachments),
        attachments,
        threadAccess,
      };
    },
    Remove: () => {
      items.splice(index, 1);
    },
    Move: ({ position }) => {
      if (position < 0 || position >= items.length)
        throw Error("Invalid queue position.");
      const [item] = items.splice(index, 1);
      items.splice(position, 0, item);
    },
    Pause: () => {
      paused = true;
    },
    Resume: () => {
      if (!items.length) throw Error("The queue is empty.");

      for (const item of items) checkProvider(run, item.provider, providers);
      paused = false;
    },
  });

  const next = {
    ...run,
    queue: {
      items,
      revision: queue.revision + 1,
      paused: paused && !!items.length,
    },
  };

  if (immediate && isClear(immediate)) {
    const cleared = newSession(next);

    return { next: cleared, start: consume(cleared, providers) };
  }

  if (immediate) return { next, start: followUp(next, immediate, providers) };

  return { next, start: active ? undefined : consume(next, providers) };
}
