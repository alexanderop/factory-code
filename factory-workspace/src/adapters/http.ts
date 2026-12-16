import { factoryHost } from "./factoryHost.ts";
import { submission, confirmedStart } from "./submissions.ts";
import { RunningShells } from "../../shared/terminal.ts";
import { ReplyPreview } from "../../shared/streaming.ts";
import { loadDrafts } from "./drafts.ts";
import { Effect, Queue, Stream, Schema as S } from "effect";
import { FileRequest } from "../../shared/files.ts";
import { Action, Reply, State } from "../../shared/contracts.ts";
import { Msg } from "../app/model.ts";
import { RunnerTransfers } from "../../shared/uploads.ts";
import {
  Request,
  SteerRequest,
  TurnRequest,
  DismissTask,
  CancelTransfer,
} from "../app/ports.ts";

let latestState: typeof State.Type | undefined;

class Rejected extends Error {}

async function perform(action: Action, signal: AbortSignal) {
  const res = await fetch("/api/action", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Factory-Code": "1",
    },
    body: JSON.stringify(action),
    signal,
  });

  const data: unknown = await res.json();

  if (!res.ok) throw new Rejected(String(data));

  return S.decodeUnknownSync(Reply)(data);
}

export const dismissTaskLayer = DismissTask.toLayer(
  Effect.succeed(({ id }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch("/api/dismiss-task", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Factory-Code": "1",
          },
          signal,
          body: JSON.stringify(id),
        });

        if (!response.ok) throw Error();

        return Msg.TaskDismissed({ error: "" });
      },
      catch: () =>
        Msg.TaskDismissed({ error: "Could not dismiss this task. Try again." }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export const cancelTransferLayer = CancelTransfer.toLayer(
  Effect.succeed(({ token }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch("/api/cancel-transfer", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Factory-Code": "1",
          },
          signal,
          body: JSON.stringify(token),
        });

        return Msg.CancelResult({
          error: response.ok
            ? ""
            : "Transfer already ended. Check delivery before retrying.",
        });
      },
      catch: () =>
        Msg.CancelResult({
          error:
            "Could not confirm cancellation. Check delivery before retrying.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export const turnLayer = TurnRequest.toLayer(
  Effect.succeed(({ action }) =>
    Effect.tryPromise({
      try: async (signal) => {
        await perform(action, signal);

        return Msg.TurnResult({ action, error: "" });
      },
      catch: (e) =>
        Msg.TurnResult({
          action,
          error:
            e instanceof Error
              ? e.message
              : "Check the thread before retrying.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export const steerLayer = SteerRequest.toLayer(
  Effect.succeed(({ action }) =>
    Effect.tryPromise({
      try: async (signal) => {
        await perform(action, signal);

        return Msg.Steered({ action, error: "" });
      },
      catch: (e) =>
        Msg.Steered({
          action,
          error:
            e instanceof Error
              ? e.message
              : "Delivery failed. Check the conversation before retrying.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

async function request(
  action: Action,
  draftKey: string | undefined,
  signal: AbortSignal,
) {
  if (
    !latestState ||
    !(Action.guards.Start(action) || Action.guards.StartModels(action)) ||
    (Action.guards.Start(action) &&
      (action.remoteVersion !== undefined || action.draftShell))
  )
    return perform(action, signal);

  const intent = await submission(latestState.database, draftKey, action);

  try {
    const reply = await perform({ ...action, submissionId: intent.id }, signal);
    intent.clear();

    return reply;
  } catch (error) {
    if (error instanceof Rejected) {
      intent.clear();
      throw error;
    }

    const accepted = confirmedStart(latestState, action, intent.id);

    if (accepted) {
      intent.clear();

      return accepted;
    }

    throw Error(
      "Could not confirm delivery. Check Agent activity or retry the same message.",
    );
  }
}

export const requestLayer = Request.toLayer(
  Effect.succeed(({ action, draftKey, compare }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const reply = await request(action, draftKey, signal);

        if (
          Action.guards.Files(action) &&
          FileRequest.guards.List(action.request)
        )
          return Msg.ListedFiles({
            id: action.id,
            paths: reply.files?.paths ?? [],
            error: "",
          });

        if (compare && reply.files?.file)
          return Msg.ComparedFile({ id: reply.id, file: reply.files.file });

        return Msg.Done({
          addedProject:
            Action.guards.Add(action) || Action.guards.CreateProject(action)
              ? (reply.state.projects.find((p) => p.id === reply.id) ?? null)
              : null,
          action,
          receipt: reply.receipt ?? null,
          batch: reply.batch ?? null,
          files: reply.files ?? null,
          git: reply.git ?? null,
          id: reply.id,
          defaults: reply.state.defaults,
          plan: reply.plan ?? null,
          rewindPlan: reply.rewindPlan ?? null,
          remotePlan: reply.remotePlan ?? null,
        });
      },
      catch: (e) => {
        const message = e instanceof Error ? e.message : String(e);

        return Action.guards.Files(action) &&
          FileRequest.guards.List(action.request)
          ? Msg.ListedFiles({ id: action.id, paths: [], error: message })
          : Msg.Error({ message });
      },
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export const snapshots = Stream.callback<Msg>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      void window.factoryCodeDesktop
        ?.editors?.()
        .then((items) => {
          let preferred = "";

          try {
            preferred = localStorage.getItem("factory-code.editor") ?? "";
          } catch {
            /* Session preference only. */
          }

          Queue.offerUnsafe(queue, Msg.Editors({ items, preferred }));
        })
        .catch(() =>
          Queue.offerUnsafe(
            queue,
            Msg.Error({ message: "Could not list installed editors." }),
          ),
        );
      const host = factoryHost((msg) => Queue.offerUnsafe(queue, msg), request);
      const stream = new EventSource("/api/events");
      let loaded = false;
      const shells = S.decodeUnknownSync(S.fromJsonString(RunningShells));
      stream.addEventListener("shells", (event) => {
        try {
          Queue.offerUnsafe(
            queue,
            Msg.ShellList({ items: shells(event.data) }),
          );
        } catch {
          Queue.offerUnsafe(
            queue,
            Msg.ShellSaved({ error: "Invalid terminal list." }),
          );
        }
      });
      const frame = S.decodeUnknownSync(S.fromJsonString(ReplyPreview));
      const transfers = S.decodeUnknownSync(S.fromJsonString(RunnerTransfers));
      stream.addEventListener("transfers", (event) => {
        try {
          Queue.offerUnsafe(
            queue,
            Msg.TransferProgress({ items: transfers(event.data) }),
          );
        } catch {
          Queue.offerUnsafe(
            queue,
            Msg.CancelResult({ error: "Invalid runner progress." }),
          );
        }
      });
      stream.addEventListener("reply", (event) => {
        try {
          Queue.offerUnsafe(
            queue,
            Msg.StreamReply({ frame: frame(event.data) }),
          );
        } catch {
          Queue.offerUnsafe(
            queue,
            Msg.Error({ message: "Invalid reply preview." }),
          );
        }
      });
      stream.onmessage = (e) => {
        try {
          const state = S.decodeUnknownSync(State)(JSON.parse(e.data));
          latestState = state;
          Queue.offerUnsafe(
            queue,
            loaded
              ? Msg.Live({ state })
              : Msg.Live({ state, stored: loadDrafts(state.database) }),
          );
          loaded = true;
          host?.publish(state);
        } catch {
          Queue.offerUnsafe(
            queue,
            Msg.Error({ message: "Invalid workspace snapshot." }),
          );
        }
      };

      stream.onerror = () => {
        host?.offline();
        Queue.offerUnsafe(queue, Msg.Lost());
      };

      return () => {
        host?.close();
        stream.close();
      };
    }),
    (release) => Effect.sync(release),
  ),
);
