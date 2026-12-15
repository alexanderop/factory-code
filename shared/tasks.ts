import { Schema as S } from "effect";
import { DesignAction } from "./design.ts";

export const DesignWork = S.Union([
  DesignAction.cases.Create,
  DesignAction.cases.Research,
  DesignAction.cases.Review,
]);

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

  if (action.base) return "Generate revision";

  return action.pair ? "Generate 2 prototypes" : "Generate prototype";
}

export function taskAction(task: Task) {
  if (task.status === "running") return "Inspect";

  if (Task.guards.Evaluation(task)) return "View results";

  if (task.status !== "completed")
    return DesignAction.guards.Create(task.action)
      ? "Edit brief"
      : "Review request";

  if (!DesignAction.guards.Create(task.action)) return "View system";

  return task.versions.length > 1 ? "Compare prototypes" : "View prototype";
}

export function taskTitle(task: Task) {
  return Task.guards.Design(task)
    ? designTitle(task.action)
    : "Evaluate " + task.name;
}
