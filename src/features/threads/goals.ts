import { modelOptions } from "../../../shared/models.ts";
import {
  Action,
  QueueChange,
  providerName,
  type Run,
} from "../../../shared/contracts.ts";
import {
  canGoal,
  goalAction,
  goalCommand,
  workingGoal,
  type ThreadGoal,
} from "../../../shared/goals.ts";
import { threadIds } from "../../../shared/context.ts";
import {
  selected,
  Msg,
  set,
  send,
  type Model,
  usesDirect,
} from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Actions, Button, Icon, Property } from "../../components/controls.ts";
import { accessNote } from "../context/view.ts";

const icons = {
  active: "Play",
  paused: "Pause",
  blocked: "CircleAlert",
  complete: "CircleCheck",
  ended: "Square",
  usageLimited: "CircleAlert",
  budgetLimited: "CircleAlert",
} as const;

const states = {
  active: "Active",
  paused: "Paused",
  blocked: "Blocked",
  complete: "Complete",
  ended: "Loop ended",
  usageLimited: "Usage limit",
  budgetLimited: "Budget limit",
};

function progress(goal: ThreadGoal) {
  const count = goal.checks;
  const unit = goal.provider === "codex" ? "turn" : "check";

  return (
    states[goal.status] + " · " + count + " " + unit + (count === 1 ? "" : "s")
  );
}

export function goalBanner(h: H, run: Run) {
  const goal = run.goal;

  if (!goal) return false;

  return h.button
    .class("thread-goal")
    .attrs({
      type: "button",
      "aria-label": "Thread goal",
      title: goal.objective,
    })
    .on("click", set("modal", "Thread goal"))
    .children(
      Icon(h, icons[goal.status], 15),
      h.strong(progress(goal)),
      h.span.class("truncate").children(goal.objective),
      Icon(h, "ChevronRight", 14),
    );
}

export function goalNotice(
  h: H,
  m: Model,
  text = m.draft,
  provider = m.provider,
) {
  const goal = selected(m)?.goal;
  const setting = goalCommand(text)?.kind === "set";

  if (
    !setting &&
    !(
      goal?.status === "active" &&
      goal.provider === "claude-code" &&
      provider === goal.provider
    )
  )
    return false;

  return h.div
    .class("goal-notice")
    .children(
      h.strong(setting ? "Multi-turn goal" : "Continue Claude’s active goal"),
      h.p(
        "The agent can start more turns and use tools until the goal ends or you stop it. Each turn can incur charges.",
      ),
      provider === "codex" &&
        h.p(
          "Codex stores the conversation in a persistent provider thread on the machine running the agent.",
        ),
      !setting && goal && h.p(goal.objective),
    );
}

export function goalReview(m: Model) {
  const command = goalCommand(m.draft);

  if (!command) return;
  const run = selected(m);

  if (command.kind === "show")
    return { modal: "Thread goal", error: "", draft: "" };

  if (command.kind !== "set") {
    if (!run?.goal) return { error: "No goal is set." };

    if (m.attachments.length)
      return { error: "Remove files before sending a goal control." };

    if (command.kind === "resume") return { modal: "Thread goal", error: "" };

    return;
  }

  if (command.objective.length > 4000)
    return { error: "Keep the goal within 4,000 characters." };

  if (
    (run ? !canGoal(run) : !usesDirect(m)) ||
    m.comparisons.length ||
    !["codex", "claude-code"].includes(m.provider)
  )
    return {
      error:
        "Choose a single direct Codex or Claude Code agent with goal support.",
    };

  if (run?.status === "running" && m.modal !== "Change goal")
    return { modal: "Change goal", error: "" };
}

export function goalControl(m: Model) {
  const command = goalCommand(m.draft);
  const run = selected(m);

  if (run && command && command.kind !== "set" && command.kind !== "show")
    return Action.cases.Goal.make(goalAction(run, m.draft));
}

export function goalPanel(h: H, m: Model, run: Run | undefined) {
  const goal = run?.goal;

  if (!goal || !run)
    return h.div(
      h.p(
        "No goal is set. Start a direct message with /goal and describe the outcome the agent should reach.",
      ),
      h.p(
        "For example, /goal fix the flaky parser tests and verify them in three consecutive runs.",
      ),
      Actions(h).children(Button(h, { label: "Done", onClick: Msg.Close() })),
    );
  const busy = m.busy || !m.online || !canGoal(run);
  const active = !!workingGoal(run);

  const command = (name: string) =>
    send(Action.cases.Goal.make(goalAction(run, "/goal " + name)));

  return h.div(
    Property(h, providerName(goal.provider), progress(goal)),
    h.pre.class("branch-quote scroll").children(goal.objective),
    goal.tokens > 0 && Property(h, "Goal tokens", goal.tokens.toLocaleString()),
    goal.seconds > 0 && Property(h, "Time on goal", goal.seconds + " seconds"),
    goal.lastCheck && h.div(h.strong("Last retry reason"), h.p(goal.lastCheck)),
    goal.status === "ended" &&
      h.p(
        "Claude ended its goal loop. Check the last reply to confirm the outcome.",
      ),
    goal.provider === "claude-code" &&
      goal.status === "active" &&
      h.p(
        "Stop ends this turn. Your next message to Claude continues the goal.",
      ),
    goal.provider === "codex" &&
      goal.status !== "complete" &&
      goal.status !== "active" &&
      h.p(
        "Resume reopens the saved Codex thread when available. If the session is missing or other work intervened, Codex starts a new one with the saved goal and conversation history. Further turns can incur charges.",
      ),
    goal.provider === "claude-code" &&
      goal.status === "paused" &&
      h.p("Start a new /goal to retry this objective."),
    run.status === "running" &&
      h.p(
        active
          ? "Pausing or clearing stops the current goal turn and pauses queued messages."
          : goal.provider === "codex" && goal.status !== "complete"
            ? "Resume goal interrupts this turn. Queue resume waits for it to finish."
            : "Clearing leaves the current turn running.",
      ),
    Actions(h).children(
      Button(h, { label: "Done", onClick: Msg.Close() }),
      Button(h, {
        label: "Clear goal",
        disabled: busy,
        onClick: command("clear"),
      }),
      goal.provider === "codex" &&
        goal.status !== "complete" &&
        !active &&
        run.status === "running" &&
        run.provider === goal.provider &&
        Button(h, {
          label: "Queue resume",
          disabled:
            busy ||
            !!m.queuePending[run.id] ||
            !!m.steeringPending[run.id] ||
            !!run.queue?.items.some((item) => item.resumeToken === goal.token),
          onClick: send(
            Action.cases.Queue.make({
              id: run.id,
              revision: run.queue?.revision ?? 0,
              change: QueueChange.cases.Add.make({
                prompt: "/goal resume",
                resumeToken: goal.token,
                provider: goal.provider,
                model: run.model,
                ...modelOptions(run.effort, run.speed),
              }),
            }),
          ),
        }),
      goal.provider === "codex" &&
        goal.status !== "complete" &&
        Button(h, {
          label: active ? "Pause goal" : "Resume goal",
          variant: "primary",
          disabled: busy || run.provider !== goal.provider,
          onClick: command(active ? "pause" : "resume"),
        }),
    ),
  );
}

export function changeGoalPanel(h: H, m: Model, run: Run) {
  const ready =
    !m.busy &&
    m.online &&
    run.status === "running" &&
    goalCommand(m.draft)?.kind === "set";

  const immediate =
    run.provider === m.provider &&
    run.model === m.model.trim() &&
    (run.effort ?? "") === (m.effort ?? "") &&
    (run.speed ?? "") === m.speed &&
    !m.attachments.length &&
    !threadIds(m.draft).length;

  return h.div(
    goalNotice(h, m),
    h.pre.class("branch-quote scroll").children(m.draft),
    accessNote(h, m, m.draft),
    h.p(
      immediate
        ? "Starting now interrupts the current turn and pauses the remaining queue."
        : "Queue this goal to use new files, thread references or different agent settings.",
    ),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: "Queue goal",
        disabled: !ready,
        onClick: Msg.Enqueue({ mode: "Queue" }),
      }),
      immediate &&
        Button(h, {
          label: "Interrupt and start goal",
          variant: "primary",
          disabled: !ready,
          onClick: send(Action.cases.Goal.make(goalAction(run, m.draft))),
        }),
    ),
  );
}
