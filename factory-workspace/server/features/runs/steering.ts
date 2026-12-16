import {
  emptyQueue,
  SteeringInput,
  type Action,
  type State,
} from "../../../shared/contracts.ts";
import { expandReviews } from "../../../shared/context.ts";
import { steerable } from "../../../shared/steering.ts";
import type { Steer, Store, ProjectFiles } from "../../ports.ts";
import { detectIssues } from "./linkedIssues.ts";
import { append, entry } from "./events.ts";
import { pauseQueue, requestText } from "./queue.ts";

type Link = { token: string; send: Steer; busy: boolean; signal: AbortSignal };

export function steeringService(store: Pick<Store, "get" | "save">) {
  const links = new Map<string, Link>();
  const relayed = new Map<string, { token: string; busy: boolean }>();
  const listeners = new Set<() => void>();

  function broadcast() {
    for (const notify of listeners) notify();
  }

  function open(id: string, signal: AbortSignal) {
    let current: Link | undefined;
    let closed = false;

    function close() {
      closed = true;

      if (current && links.get(id) === current) {
        links.delete(id);
        broadcast();
      }

      signal.removeEventListener("abort", close);
    }

    signal.addEventListener("abort", close, { once: true });

    return {
      ready(send: Steer) {
        if (closed || signal.aborted || current) return;
        current = { token: crypto.randomUUID(), send, busy: false, signal };
        links.set(id, current);
        broadcast();
      },
      close,
    };
  }

  function checkIdle(id: string) {
    if (links.get(id)?.busy)
      throw Error("Wait for the agent to acknowledge the previous message.");
  }

  async function deliver(
    { id, token, revision, input }: Extract<Action, { _tag: "Steer" }>,
    verify: ProjectFiles["verifyUploads"],
    questionKey?: string,
  ) {
    const link = links.get(id);
    const run = store.get(id);

    if (
      !link ||
      link.token !== token ||
      link.signal.aborted ||
      run.status !== "running" ||
      run.archived ||
      run.missing ||
      run.remote ||
      run.cloud
    )
      throw Error("The agent is no longer accepting messages for this turn.");
    checkIdle(id);
    const queue = run.queue ?? emptyQueue;

    if (queue.revision !== revision)
      throw Error("The queue changed. Check the latest messages.");
    const queued = SteeringInput.guards.Queued(input);
    const turn = queued ? queue.items.find((i) => i.id === input.item) : input;

    if (!turn) throw Error("This message is no longer queued.");

    if (!steerable(run, turn))
      throw Error(
        "Queue this message for a new turn with its own settings and context.",
      );
    const attachments = turn.attachments ?? [];
    const prompt = requestText(turn.prompt, attachments);
    const paths = verify(attachments);

    const files = attachments.map(({ name, type, size }, i) => ({
      name,
      type,
      size,
      path: paths[i],
    }));

    link.busy = true;
    broadcast();

    try {
      await link.send(expandReviews(prompt), files);
      const latest = store.get(id);

      if (
        links.get(id) !== link ||
        latest.status !== "running" ||
        (latest.queue ?? emptyQueue).revision !== revision
      )
        throw Error(
          "The turn changed during delivery. Check the thread before retrying.",
        );

      const items = queued
        ? queue.items.filter((item) => item.id !== input.item)
        : queue.items;

      const record = { ...entry(latest.stage, "steer", prompt), attachments };

      const answered = questionKey
        ? {
            ...latest,
            questions:
              latest.questions?.filter((q) => q.key !== questionKey) ?? [],
          }
        : latest;

      store.save(
        append(detectIssues(answered, record.text), record, {
          queue: {
            items,
            paused: queue.paused && !!items.length,
            revision: revision + 1,
          },
        }),
      );

      return { id };
    } catch (error) {
      // A disconnect can leave delivery uncertain. Do not automatically
      // consume the same queued input when the worker resolves.
      if (queued && links.get(id) === link) {
        const latest = store.get(id);
        const paused = pauseQueue(latest);

        if (paused !== latest) store.save(paused);
      }

      throw error;
    } finally {
      link.busy = false;

      if (links.get(id) === link) broadcast();
    }
  }

  return {
    open,
    checkIdle,
    deliver,
    relay(
      id: string,
      control: { token: string; busy: boolean } | null | undefined,
    ) {
      const prior = relayed.get(id);

      if (prior?.token === control?.token && prior?.busy === control?.busy)
        return;

      if (control) relayed.set(id, control);
      else relayed.delete(id);
      broadcast();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    snapshot(): State["steering"] {
      return Object.fromEntries([
        ...relayed,
        ...[...links].map(
          ([id, { token, busy }]) => [id, { token, busy }] as const,
        ),
      ]);
    },
  };
}
