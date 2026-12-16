import {
  Action,
  emptyQueue,
  QueueChange,
  SteeringInput,
  type QueuedTurn,
  type Run,
} from "../../../shared/contracts.ts";
import { activeControl, steerable } from "../../../shared/steering.ts";
import { modelOptions } from "../../../shared/models.ts";
import { attachmentFields } from "../../../shared/uploads.ts";
import { selected, type Model } from "../../app/model.ts";

export function draftControl(m: Model, run: Run) {
  const control = activeControl(m.data, run);

  if (!control) return;

  const draft = {
    provider: m.provider,
    model: m.model.trim(),
    ...modelOptions(m.effort, m.speed),
    prompt: m.draft,
    ...attachmentFields(m.attachments),
  };

  if (!steerable(run, draft)) return;

  return { control, draft, preferred: m.activity.follow === "Steer" };
}

export function steerDraft(m: Model, run: Run) {
  const available = draftControl(m, run);

  if (!available) return;

  return Action.cases.Steer.make({
    id: run.id,
    token: available.control.token,
    revision: (run.queue ?? emptyQueue).revision,
    input: SteeringInput.cases.Draft.make(available.draft),
  });
}

export function queuedAction(m: Model, run: Run, turn: QueuedTurn) {
  const control = activeControl(m.data, run);
  const target = { id: run.id, revision: (run.queue ?? emptyQueue).revision };
  const item = turn.id;

  if (control && steerable(run, turn)) {
    return Action.cases.Steer.make({
      ...target,
      token: control.token,
      input: SteeringInput.cases.Queued.make({ item }),
    });
  }

  const active = run.status === "running" || run.status === "waiting";

  if (active && run.queue?.items[0]?.id === item) return;

  return Action.cases.Queue.make({
    ...target,
    change: active
      ? QueueChange.cases.Move.make({ item, position: 0 })
      : QueueChange.cases.Now.make({ item }),
  });
}

export function firstQueued(m: Model) {
  const run = selected(m);
  const first = run?.queue?.items[0];

  if (
    !run ||
    !first ||
    run.archived ||
    run.missing ||
    (run.remote && !run.remote.interactive) ||
    run.cloud ||
    !m.online ||
    m.busy ||
    m.queuePending[run.id] ||
    m.steeringPending[run.id] ||
    activeControl(m.data, run)?.busy
  )
    return;

  return queuedAction(m, run, first);
}

export function afterSteer(
  m: Model,
  action: Extract<Action, { _tag: "Steer" | "ReplyQuestion" }>,
  error: string,
): Model {
  const { id } = action;
  const steeringPending = { ...m.steeringPending };
  delete steeringPending[id];
  const next = { ...m, steeringPending, error: error || m.error };

  if (Action.guards.ReplyQuestion(action)) return next;
  const { input } = action;

  if (error || !SteeringInput.guards.Draft(input)) return next;

  return clearSubmittedDraft(next, id, input);
}

export function clearSubmittedDraft(
  next: Model,
  id: string,
  input: Pick<QueuedTurn, "prompt" | "attachments">,
): Model {
  if (id === next.thread) {
    return {
      ...next,
      recall: -1,
      draft: next.draft === input.prompt ? "" : next.draft,
      attachments: next.attachments.filter(
        (f) => !input.attachments?.some((a) => a.id === f.id),
      ),
    };
  }

  const previous = next.drafts[id];

  if (!previous) return next;
  const drafts = { ...next.drafts };
  const text = previous.text === input.prompt ? "" : previous.text;

  const attachments = (previous.attachments ?? []).filter(
    (f) => !input.attachments?.some((a) => a.id === f.id),
  );

  if (!text && !attachments.length && !previous.note && !previous.commit)
    delete drafts[id];
  else drafts[id] = { ...previous, text, attachments };

  return { ...next, drafts };
}
