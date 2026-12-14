import { Action, type Run } from "../../../shared/contracts.ts";
import {
  currentQuestion,
  type QuestionSet,
} from "../../../shared/questions.ts";
import { activeControl } from "../../../shared/steering.ts";
import { Msg, send, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button } from "../../components/controls.ts";
import { picker, shelf } from "../attachments/view.ts";
import { keyFor, responses } from "./state.ts";

function questionCard(h: H, m: Model, run: Run, set: QuestionSet) {
  const { items, blocking } = set;
  const index = m.questionPages[set.key] ?? 0;
  const key = keyFor(set, index);
  const item = items[index];
  const answers = responses(m, set);
  const answer = answers[index];

  const control = currentQuestion(run, set)
    ? activeControl(m.data, run)
    : undefined;

  const idle = run.status !== "running" && run.status !== "waiting";
  const mode = blocking ? "reply" : control ? "steer" : "start";

  const pending = m.uploads.filter((u) =>
    u.owner.startsWith("question/" + set.key + "/"),
  );

  const count = items.reduce(
    (sum, _, i) =>
      sum + (m.questionDrafts[keyFor(set, i)]?.attachments.length ?? 0),
    pending.length,
  );

  const locked = m.busy || !!m.steeringPending[run.id];

  const unavailable =
    !blocking &&
    (control ? control.busy : !idle || !!run.pendingMerge || !!run.missing);

  const missing = answers.findIndex(
    (a) => !a.text.trim() && !a.choices.length && !a.attachments.length,
  );

  const message = (delivery: "reply" | "steer" | "start" | "dismiss") =>
    send(
      Action.cases.ReplyQuestion.make({
        id: run.id,
        key: set.key,
        version: run.updated,
        token: control?.token ?? "",
        mode: delivery,
        answers: delivery === "dismiss" ? [] : answers,
      }),
    );

  const page = (i: number) => Msg.QuestionPage({ key: set.key, index: i });

  const label = {
    reply: "Send answers",
    steer: "Steer with answers",
    start: "Start new turn with answers",
  }[mode];

  return h.div
    .key(set.key)
    .class("question-card")
    .attrs({ role: "group", "aria-label": "Agent questions" })
    .children(
      h.div.class("apart").children(
        h.small
          .class("question-state")
          .attr("role", "status")
          .children(
            blocking
              ? "Waiting for your answer"
              : idle
                ? "Open question"
                : "Agent can keep working",
          ),
        Button(h, {
          label: "Dismiss",
          accessibleLabel: "Dismiss questions",
          variant: "plain",
          disabled: locked || !m.online,
          onClick: message("dismiss"),
        }),
      ),
      h.div
        .key(key)
        .class("question-body")
        .children(
          h.div
            .class("line")
            .children(
              items.length > 1 && h.small(index + 1 + " of " + items.length),
              item.header && h.small(item.header),
              item.multiple && h.small("Select all that apply"),
            ),
          h.strong.attr("aria-live", "polite").children(item.question),
          item.options.map((o, i) =>
            h.button
              .key(String(i))
              .class("question-option")
              .attrs({
                type: "button",
                "aria-pressed": String(answer.choices.includes(i)),
                "aria-label": o.label,
              })
              .disabled(locked)
              .on(
                "click",
                Msg.QuestionChoice({ key, index: i, multiple: item.multiple }),
              )
              .children(
                h.span(o.label),
                o.description && h.small(o.description),
              ),
          ),
          item.custom &&
            (item.multiple || !answer.choices.length) &&
            h.div
              .class("question-custom")
              .attrs({
                "data-upload-owner": locked || m.modal ? "" : key,
                "data-count": String(count),
              })
              .children(
                shelf(h, answer.attachments, m, key),
                h.div.class("line").children(
                  h.textarea
                    .attrs({
                      rows: "2",
                      "aria-label": "Custom answer",
                      placeholder: item.options.length
                        ? "Other answer…"
                        : "Your answer…",
                    })
                    .disabled(locked)
                    .value(answer.text)
                    .on("input", (e) =>
                      Msg.QuestionText({ key, text: e.value }),
                    ),
                  picker(h, m, true),
                ),
              ),
          item.custom &&
            !item.multiple &&
            answer.choices.length > 0 &&
            Button(h, {
              label: "Use a custom answer",
              variant: "plain",
              disabled: locked,
              onClick: Msg.QuestionChoice({
                key,
                index: answer.choices[0],
                multiple: false,
              }),
            }),
        ),
      run.remote &&
        h.small(
          "Answers and included files go to " +
            run.remote.name +
            " · " +
            run.remote.project,
        ),
      mode === "start" &&
        h.small(
          unavailable
            ? "Finish the current work before starting another turn."
            : "This starts another agent turn and may incur charges.",
        ),
      h.div
        .key(mode + "-" + index)
        .class("line question-actions")
        .children(
          index > 0 &&
            Button(h, {
              label: "Previous question",
              variant: "plain",
              onClick: page(index - 1),
            }),
          index < items.length - 1
            ? Button(h, { label: "Next question", onClick: page(index + 1) })
            : missing !== -1 && missing < index
              ? Button(h, {
                  label: "Answer question " + (missing + 1),
                  onClick: page(missing),
                })
              : Button(h, {
                  label,
                  variant: "primary",
                  disabled:
                    locked ||
                    !m.online ||
                    unavailable ||
                    pending.length > 0 ||
                    missing !== -1,
                  onClick: message(mode),
                }),
        ),
    );
}

export function questionPanel(h: H, m: Model, run: Run) {
  if (
    !run.questions?.length ||
    run.archived ||
    run.cloud ||
    (run.remote && !run.remote.interactive)
  )
    return false;

  const sets = [...run.questions].sort(
    (a, b) => Number(b.blocking) - Number(a.blocking),
  );

  return h.div
    .key("questions-" + run.id)
    .class("question-panel scroll")
    .children(sets.map((set) => questionCard(h, m, run, set)));
}
