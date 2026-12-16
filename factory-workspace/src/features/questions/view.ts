import { CloudWatchSetup } from "../aws/view.ts";
import { runnerTrust } from "../threads/runnerTrust.ts";
import {
  Action,
  localFactoryReady,
  runnerTrusted,
  type Run,
} from "../../../shared/contracts.ts";
import {
  currentQuestion,
  answered,
  acceptsNotes,
  primaryQuestion,
  questionLabel,
  type QuestionSet,
} from "../../../shared/questions.ts";
import { activeControl } from "../../../shared/steering.ts";
import { Msg, send, set as field, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { picker, shelf } from "../attachments/view.ts";
import { hostQuestions } from "./host.ts";
import { questionNavigation } from "./navigation.ts";
import { keyFor, responses } from "./state.ts";

function questionCard(
  h: H,
  m: Model,
  run: Run,
  set: QuestionSet,
  hosted: boolean,
) {
  const { items, blocking, factoryStage } = set;

  const stage = run.factory.steps.find(
    (s) => s.id === (factoryStage ?? run.entries[set.index]?.stage),
  );

  const stageName = run.factory.path && stage ? stage.label + " · " : "";
  const saved = m.questionPages[set.key] ?? 0;
  const index = saved >= 0 && saved < items.length ? saved : 0;
  const required = set.stageInput === "required";
  const notes = acceptsNotes(set);
  const key = keyFor(set, index);
  const item = items[index];
  const answers = responses(m, set);
  const answer = answers[index];

  const control = currentQuestion(run, set)
    ? activeControl(m.data, run)
    : undefined;

  const idle = run.status !== "running" && run.status !== "waiting";

  const mode =
    blocking || set.stageInput ? "reply" : control ? "steer" : "start";

  const pending = m.uploads.filter((u) =>
    items.some((_, i) => u.owner === keyFor(set, i)),
  );

  const count = items.reduce(
    (sum, _, i) =>
      sum + (m.questionDrafts[keyFor(set, i)]?.attachments.length ?? 0),
    pending.length,
  );

  const stopping =
    m.stopping[run.id] ===
    run.entries.findLastIndex((e) => e.kind === "request");

  const locked = m.busy || stopping || !!m.steeringPending[run.id];

  const project = factoryStage
    ? m.data.projects.find((p) => p.id === run.project)
    : undefined;

  const runnerRevision = project?.factory?.sketchcastRunner;

  const changed =
    !!runnerRevision && runnerRevision !== run.factory.sketchcastRunner;

  const available =
    project &&
    !project.inherited &&
    localFactoryReady(project) &&
    runnerRevision;

  const unavailable = factoryStage
    ? !available || !runnerTrusted(project)
    : !blocking &&
      !set.stageInput &&
      (control ? control.busy : !idle || !!run.pendingMerge || !!run.missing);

  const filled = answers.map((answer, i) =>
    answered(items[i], answer, notes || items[i].multiple),
  );

  const missing = filled.indexOf(false);
  const dirty = count > 0 || answers.some((a) => a.text || a.choices.length);

  const stop = send(
    Action.cases.Stop.make({
      id: run.id,
      turn: run.entries.findLastIndex((e) => e.kind === "request"),
    }),
  );

  const moreRequired = run.questions?.some(
    (q) => q.key !== set.key && q.stageInput === "required",
  );

  const discard = required || !!factoryStage ? "Stop run" : "Dismiss questions";

  const message = (delivery: "reply" | "steer" | "start" | "dismiss") => {
    const reply = {
      id: run.id,
      key: set.key,
      version: run.updated,
      token: control?.token ?? "",
      mode: delivery,
      answers: delivery === "dismiss" ? [] : answers,
    };

    return send(
      Action.cases.ReplyQuestion.make(
        changed ? { ...reply, runnerRevision } : reply,
      ),
    );
  };

  if (
    item.cloudWatch &&
    items.length === 1 &&
    !blocking &&
    !factoryStage &&
    !set.stageInput &&
    !run.remote &&
    !run.design
  ) {
    return CloudWatchSetup(h, {
      key: set.key,
      props: {
        id: run.id,
        locked:
          locked || !m.online || !idle || !!run.pendingMerge || !!run.missing,
      },
      onEmit: {
        Dismissed: () => message("dismiss"),
        Approved: () =>
          send(
            Action.cases.ReplyQuestion.make({
              id: run.id,
              key: set.key,
              version: run.updated,
              token: "",
              mode: "start",
              answers: [{ choices: [0], text: "", attachments: [] }],
            }),
          ),
      },
    });
  }

  const page = (i: number) => Msg.QuestionPage({ key: set.key, index: i });

  const label = {
    reply: set.stageInput
      ? required && !moreRequired
        ? "Continue with answers"
        : "Save answers"
      : factoryStage
        ? "Send answers and rerun"
        : "Send answers",
    steer: "Steer with answers",
    start: "Start new turn with answers",
  }[mode];

  const last = index === items.length - 1;
  const confirming = m.discardQuestions === set.key;

  const dismiss =
    dirty && !confirming
      ? field("discardQuestions", set.key)
      : required
        ? stop
        : message("dismiss");

  const disabled = locked || !m.online;

  const canSubmit =
    !disabled && !unavailable && !pending.length && missing === -1;

  const review =
    items.length > 1 &&
    last &&
    h.details.class("question-review").children(
      h.summary(
        "Review answers · " +
          filled.filter(Boolean).length +
          " of " +
          items.length +
          " answered",
      ),
      answers.map((a, i) =>
        h.button
          .key(String(i))
          .class("question-nav")
          .on("click", page(i))
          .children(
            h.small(questionLabel(items[i])),
            h.span(
              [
                ...a.choices.map((n) => items[i].options[n]?.label),
                a.text,
                ...a.attachments.map((f) => f.name),
              ]
                .filter(Boolean)
                .join(" · ") || "Unanswered",
            ),
          ),
      ),
    );

  const runner = [
    factoryStage &&
      !available &&
      h.small(
        "The local project runner is unavailable. Check the project’s factory before answering.",
      ),
    changed &&
      h.small(
        "The project runner changed. Rerunning will use the updated blueprint and runner.",
      ),
    available && !runnerTrusted(project) && runnerTrust(h, project, disabled),
  ];

  const notice = [
    required &&
      last &&
      (moreRequired
        ? "Save these answers to review the next request."
        : "This stage will continue with your answers in another agent call. Charges may apply."),
    run.remote &&
      "Answers and included files go to " +
        run.remote.name +
        " · " +
        run.remote.project,
    factoryStage &&
      last &&
      "The factory will restart at Intake with your original request and answers. This may incur charges.",
    mode === "start" &&
      (unavailable
        ? "Finish the current work before starting another turn."
        : "This starts another agent turn and may incur charges."),
  ]
    .filter(Boolean)
    .join(" ");

  const header =
    stageName +
    (required
      ? "Needs your input"
      : set.stageInput
        ? "Optional · Agent working"
        : blocking
          ? factoryStage
            ? "Waiting for your input"
            : "Waiting for your answer"
          : idle
            ? "Open question"
            : "Agent can keep working");

  const confirmLabel =
    required || factoryStage
      ? "Discard answers and stop"
      : "Discard all answers";

  if (hosted) {
    if (m.modal) return false;

    return h.div
      .key(set.key)
      .class("question-content")
      .onMount(
        hostQuestions({
          set,
          submit: message(mode),
          dismiss,
          input: {
            index,
            selected: answer.choices,
            text: answer.text,
            header,
            disabled,
            canAdvance: last ? canSubmit : filled[index],
            submitLabel: label,
            confirming,
            dismissLabel: confirming ? confirmLabel : discard,
            notice,
          },
        }),
      )
      .children(
        !factoryStage &&
          item.custom &&
          h.div
            .class("line")
            .attrs({
              "data-upload-owner": locked ? "" : key,
              "data-count": String(count),
            })
            .children(picker(h, m, true), shelf(h, answer.attachments, m, key)),
        review,
        runner,
      );
  }

  const progress = index + 1 + " of " + items.length;

  return h.details
    .key(set.key)
    .attr("open", "")
    .onMount(questionNavigation({}))
    .class("question-card")
    .attrs({
      "aria-label": factoryStage ? "Factory questions" : "Agent questions",
    })
    .children(
      h.summary
        .class("question-heading")
        .attr(
          "aria-label",
          "Question " + progress + " · " + questionLabel(item),
        )
        .children(
          Icon(h, "ChevronRight", 14),
          h.small
            .class("question-state")
            .attr("role", "status")
            .children(header),
          items.length > 1 && h.small(progress),
          h.small
            .class("question-preview truncate")
            .attr("aria-hidden", "true")
            .children(item.question),
        ),
      h.div.class("question-content").children(
        h.div
          .key(key)
          .class("question-body")
          .children(
            (run.questions?.length ?? 0) > 1 &&
              h.small(
                "One of " +
                  run.questions!.length +
                  " requests · Next after submission",
              ),
            ((!factoryStage && item.header) || item.multiple) &&
              h.div
                .class("line")
                .children(
                  !factoryStage && item.header && h.small(item.header),
                  item.multiple && h.small("Select all that apply"),
                ),
            h.strong.attr("aria-live", "polite").children(item.question),
            item.detail &&
              (item.options.length > 1
                ? h.details
                    .class("question-context")
                    .children(
                      h.summary("Show full question"),
                      h.p(item.detail),
                      item.header && h.small(item.header),
                    )
                : h.p.class("question-detail").children(item.detail)),
            item.options.map((o, i) =>
              h.button
                .key(String(i))
                .class("question-option")
                .attrs({
                  type: "button",
                  "data-custom":
                    item.custom && /^other$/i.test(o.label.trim())
                      ? "true"
                      : "false",
                  "aria-pressed": String(answer.choices.includes(i)),
                  "aria-label": o.label,
                  "aria-description": [
                    o.recommended && "Recommended",
                    o.description !== o.label && o.description,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                })
                .attr("aria-keyshortcuts", i < 9 ? String(i + 1) : undefined)
                .disabled(locked)
                .on(
                  "click",
                  Msg.QuestionChoice({
                    key,
                    index: i,
                    multiple: item.multiple,
                  }),
                )
                .children(
                  h.span.children(
                    o.label,
                    o.recommended &&
                      h.small
                        .class("recommended-option")
                        .children("Recommended"),
                  ),
                  i < 9 &&
                    h.kbd.attr("aria-hidden", "true").children(String(i + 1)),
                  o.description &&
                    o.description !== o.label &&
                    h.small(o.description),
                ),
            ),
            item.custom &&
              (notes || item.multiple || !answer.choices.length) &&
              h.div
                .class("question-custom")
                .attrs({
                  "data-upload-owner":
                    factoryStage || locked || m.modal ? "" : key,
                  "data-count": String(count),
                })
                .children(
                  shelf(h, answer.attachments, m, key),
                  h.div.class("line").children(
                    h.textarea
                      .attrs({
                        rows: "2",
                        "aria-label": "Custom answer",
                        placeholder:
                          notes && item.options.length
                            ? "Write your own answer or add details…"
                            : item.options.length
                              ? "Other answer…"
                              : "Your answer…",
                      })
                      .disabled(locked)
                      .value(answer.text)
                      .on("input", (e) =>
                        Msg.QuestionText({ key, text: e.value }),
                      ),
                    !factoryStage && picker(h, m, true),
                  ),
                ),
            item.custom &&
              !notes &&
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
            review,
          ),
        runner,
        notice && h.small(notice),
        h.div
          .key(mode + "-" + index)
          .class("line question-actions")
          .children(
            confirming
              ? [
                  Button(h, {
                    label: "Keep editing",
                    variant: "plain",
                    onClick: field("discardQuestions", ""),
                  }),
                  Button(h, {
                    label: confirmLabel,
                    disabled,
                    onClick: dismiss,
                  }),
                ]
              : Button(h, {
                  label: required || factoryStage ? "Stop run" : "Dismiss",
                  accessibleLabel: discard,
                  variant: "plain",
                  className: "question-dismiss",
                  disabled,
                  onClick: dismiss,
                }),
            index > 0 &&
              Button(h, {
                label: "Previous",
                accessibleLabel: "Previous question",
                className: "question-nav",
                variant: "plain",
                onClick: page(index - 1),
              }),
            index < items.length - 1
              ? Button(h, {
                  label: "Next",
                  accessibleLabel: "Next question",
                  className: "question-nav",
                  onClick: page(index + 1),
                })
              : missing !== -1 && missing < index
                ? Button(h, {
                    label: "Answer question " + (missing + 1),
                    className: "question-nav",
                    onClick: page(missing),
                  })
                : Button(h, {
                    label,
                    variant: "primary",
                    disabled: !canSubmit,
                    onClick: message(mode),
                  }),
          ),
      ),
    );
}

function interruptedAnswers(h: H, m: Model, run: Run) {
  const drafts = run.interruptedQuestions?.flatMap((set) =>
    responses(m, set).flatMap((answer, i) => {
      const item = set.items[i];

      const value = [
        ...answer.choices.map((n) => item.options[n]?.label),
        answer.text,
        ...answer.attachments.map((f) => f.name),
      ]
        .filter(Boolean)
        .join(" · ");

      return value ? [h.p(questionLabel(item) + " — " + value)] : [];
    }),
  );

  if (!drafts?.length) return false;

  return h.details
    .class("question-panel question-recovery")
    .attr("open", run.status === "cancelled" ? "" : undefined)
    .children(
      h.summary("Review unsent answers"),
      h.small(
        "Copy any answers you want to keep before the next turn. Nothing was sent.",
      ),
      drafts,
    );
}

export function questionPanel(h: H, m: Model, run: Run) {
  const recovery =
    run.interruptedQuestions && !run.archived && interruptedAnswers(h, m, run);

  if (
    !run.questions?.length ||
    run.archived ||
    run.cloud ||
    (run.remote && !run.remote.interactive)
  )
    return recovery;

  const first = primaryQuestion(run)!;

  const hosted =
    m.embedded && run.id === m.thread && !!run.factory.path && !run.remote;

  return h.div
    .key("questions-" + run.id)
    .class(
      hosted ? "scroll" : "question-panel scroll",
      !!first.factoryStage && "factory-questions",
      (first.blocking || first.stageInput === "required") &&
        "focused-questions",
    )
    .children(recovery, questionCard(h, m, run, first, hosted));
}
