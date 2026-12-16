import { Effect, Layer, Schedule, Schema } from "effect";
import { Activity, Workflow, WorkflowEngine } from "effect/workflow";
import type { Run } from "../../../shared/contracts.ts";

export class WorkerError extends Schema.TaggedError<WorkerError>()(
  "WorkerError",
  {
    message: Schema.String,
  },
) {}

// SQLite owns the durable journal, including approvals and the exact next
// operation. A workflow instance owns only the live segment between waits.
// Keeping the dispatcher scoped avoids a second writer replaying cancelled jobs.
const segment = Workflow.make("FactoryCode.Run", {
  payload: { thread: Schema.String, position: Schema.Int },
  idempotencyKey: ({ thread, position }) => thread + "/" + position,
  error: WorkerError,
});

export function dispatch(
  run: Run,
  work: Effect.Effect<
    void,
    WorkerError,
    WorkflowEngine.WorkflowEngine | WorkflowEngine.WorkflowInstance
  >,
) {
  const payload = { thread: run.id, position: run.entries.length };

  const live = segment
    .toLayer(() => work)
    .pipe(Layer.provideMerge(WorkflowEngine.layerMemory));

  return WorkflowEngine.WorkflowEngine.use((engine) =>
    engine.execute(segment, {
      payload,
      executionId: segment.idempotencyKey(payload),
    }),
  ).pipe(Effect.provide(live));
}

export function activity(
  run: Run,
  kind: "worker" | "route",
  execute: Effect.Effect<string, WorkerError>,
  commit: (text: string) => void,
) {
  // The event position distinguishes repeated visits to a stage and later
  // requests in the same drain. A provider can have external side effects.
  return Activity.make({
    name: kind + "/" + (run.execution?.position ?? run.entries.length),
    success: Schema.String,
    error: WorkerError,
    interruptRetryPolicy: Schedule.recurs(0),
    execute: run.execution?.receipt
      ? Effect.succeed(run.execution.receipt.text)
      : execute.pipe(Effect.tap((text) => Effect.sync(() => commit(text)))),
  });
}
