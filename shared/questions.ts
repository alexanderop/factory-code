import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";
import { Attachments, attachmentProblem } from "./uploads.ts";
import { currentPreview } from "./streaming.ts";

export const QuestionItem = S.Struct({
  cloudWatch: S.optionalKey(S.Boolean),
  decisionKey: S.optionalKey(S.String),
  header: S.String,
  question: S.String,
  detail: S.optionalKey(S.String),
  options: S.Array(
    S.Struct({
      label: S.String,
      description: S.String,
      recommended: S.optionalKey(S.Boolean),
    }),
  ),
  multiple: S.Boolean,
  custom: S.Boolean,
});

export type QuestionItem = typeof QuestionItem.Type;

export const StageDecision = S.Struct({
  key: S.String,
  header: S.String,
  question: S.String,
  choices: S.Array(S.String),
  text: S.String,
  files: S.Array(S.String),
});

export type StageDecision = typeof StageDecision.Type;

export function questionLabel(item: Pick<QuestionItem, "header" | "question">) {
  return [item.header.trim(), item.question].filter(Boolean).join(" · ");
}

export const StageInput = S.Literals(["required", "optional"]);

export const QuestionSet = S.Struct({
  stageInput: S.optionalKey(StageInput),
  draftIds: S.optionalKey(S.Array(S.String)),
  localNotes: S.optionalKey(S.Boolean),
  factoryStage: S.optionalKey(S.String),
  key: S.String,
  index: S.Int,
  position: S.Int,
  blocking: S.Boolean,
  items: S.Array(QuestionItem),
});

export type QuestionSet = typeof QuestionSet.Type;

export function acceptsNotes(set: QuestionSet) {
  return !!(set.factoryStage || set.stageInput || set.localNotes);
}

export function primaryQuestion(run: Pick<Run, "questions">) {
  const sets = run.questions;

  return (
    sets?.find((q) => q.blocking) ??
    sets?.find((q) => q.stageInput === "required") ??
    sets?.[0]
  );
}

export function needsAnswer(run: Pick<Run, "status" | "questions">) {
  const set = primaryQuestion(run);

  return (
    !!set &&
    (set.blocking || set.stageInput === "required" || run.status !== "running")
  );
}

export function factoryQuestion(run: Pick<Run, "questions" | "status">) {
  return run.status === "waiting"
    ? run.questions?.find(
        (set) => set.factoryStage || set.stageInput === "required",
      )
    : undefined;
}

export const Answer = S.Struct({
  choices: S.Array(S.Int),
  text: S.String,
  attachments: Attachments,
});

export type Answer = typeof Answer.Type;

export const replyFields = {
  runnerRevision: S.optionalKey(S.String),
  id: S.String,
  key: S.String,
  token: S.String,
  version: S.Int,
  mode: S.Literals(["reply", "steer", "start", "dismiss"]),
  answers: S.Array(Answer),
};

export function currentQuestion(run: Run, set: QuestionSet) {
  return currentPreview(run, {
    id: run.id,
    index: set.index,
    text: "",
    commentary: false,
  });
}

export function validQuestions(items: readonly QuestionItem[]) {
  return (
    items.length > 0 &&
    items.length <= 12 &&
    items.every(
      (item) =>
        (item.decisionKey === undefined ||
          /^[a-z0-9][a-z0-9_.-]{0,79}$/.test(item.decisionKey)) &&
        item.question.trim() &&
        item.question.length <= 4000 &&
        (item.detail?.length ?? 0) <= 12000 &&
        item.header.length <= 160 &&
        (item.custom || item.options.length > 0) &&
        item.options.length <= 24 &&
        item.options.every(
          (o) =>
            o.label.trim() &&
            o.label.length <= 512 &&
            o.description.length <= 2000,
        ) &&
        new Set(item.options.map((o) => o.label)).size === item.options.length,
    ) &&
    JSON.stringify(items).length <= 60000
  );
}

export function answered(
  item: QuestionItem,
  answer: Answer,
  canExplain: boolean,
) {
  return !!(
    answer.text.trim() ||
    answer.attachments.length ||
    (answer.choices.length &&
      !answer.choices.some(
        (i) =>
          canExplain &&
          item.custom &&
          /^other$/i.test(item.options[i]?.label.trim()),
      ))
  );
}

export function answerValues(
  item: QuestionItem,
  answer: Answer,
  allowNote = false,
) {
  const { choices, text, attachments } = answer;

  if (
    (!item.multiple && choices.length > 1) ||
    new Set(choices).size !== choices.length ||
    choices.some((n) => !item.options[n]) ||
    (!item.custom && (text.trim() || attachments.length)) ||
    (!item.multiple &&
      choices.length &&
      !allowNote &&
      (text.trim() || attachments.length))
  )
    throw Error("Check the selected options before sending.");
  const values = choices.map((n) => item.options[n].label);

  if (text.trim()) values.push(text.trim());
  else if (attachments.length) values.push("See attached files.");

  if (!answered(item, answer, allowNote || item.multiple))
    throw Error("Answer each question before sending.");

  return values;
}

export function formatAnswers(set: QuestionSet, answers: readonly Answer[]) {
  if (answers.length !== set.items.length)
    throw Error("Answer each question before sending.");
  const attachments = answers.flatMap((a) => a.attachments);
  const issue = attachmentProblem(attachments);

  if (issue) throw Error(issue);

  const values = set.items.map((item, i) =>
    answerValues(item, answers[i], acceptsNotes(set)),
  );

  const prompt =
    "Answers to your questions\n\n" +
    set.items
      .map(
        (item, i) =>
          questionLabel(item) +
          "\n" +
          values[i].join(", ") +
          answers[i].attachments.map((a) => "\nFile · " + a.name).join(""),
      )
      .join("\n\n");

  return { prompt, attachments, values };
}
