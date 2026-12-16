import { Schema as S } from "effect";
import { DesignAction, Designer, Starter, researchActions } from "./design.ts";

export const DesignWork = S.TaggedUnion({
  ...researchActions,
  // Historical activity is still readable. New prototypes are thread entries.
  Create: {
    provider: Designer,
    brief: S.String,
    base: S.String,
    pair: S.Boolean,
    setup: S.optionalKey(S.Boolean),
    starter: S.optionalKey(Starter),
    alternate: S.optionalKey(S.Boolean),
    point: S.optionalKey(S.String),
  },
});

export type DesignWork = typeof DesignWork.Type;

const fields = {
  id: S.String,
  project: S.String,
  started: S.Number,
  status: S.Literals([
    "running",
    "completed",
    "failed",
    "stopped",
    "interrupted",
  ]),
  error: S.String,
};

export const Task = S.TaggedUnion({
  Design: {
    ...fields,
    action: DesignWork,
    versions: S.Array(S.String),
    progress: S.optionalKey(S.String),
    bookRevision: S.optionalKey(S.Int),
    chooseStyle: S.optionalKey(S.Boolean),
  },
  Evaluation: {
    ...fields,
    suite: S.String,
    name: S.String,
    done: S.Int,
    total: S.Int,
  },
});

export type Task = typeof Task.Type;

export type DesignTask = typeof Task.cases.Design.Type;

export function designTitle(action: DesignWork) {
  if (DesignAction.guards.Research(action)) return "Research design system";

  if (DesignAction.guards.Review(action)) return "Check for design changes";

  if (action.alternate) return "Generate another option";

  if (action.base) return "Generate revision";

  return action.pair ? "Generate 2 prototypes" : "Generate prototype";
}

export function taskAction(task: Task) {
  if (task.status === "running") return "Inspect";

  if (Task.guards.Evaluation(task)) return "View results";

  if (DesignWork.guards.Create(task.action)) return "View archive";

  return task.status === "completed" ? "View system" : "Review request";
}

export function taskTitle(task: Task) {
  return Task.guards.Design(task)
    ? designTitle(task.action)
    : "Evaluate " + task.name;
}
