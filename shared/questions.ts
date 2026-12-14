import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";
import { Attachments, attachmentProblem } from "./uploads.ts";
import { currentPreview } from "./streaming.ts";

export const QuestionItem = S.Struct({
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

export const QuestionSet = S.Struct({
  factoryStage: S.optionalKey(S.String),
  key: S.String,
  index: S.Int,
  position: S.Int,
  blocking: S.Boolean,
  items: S.Array(QuestionItem),
});

export type QuestionSet = typeof QuestionSet.Type;

export function factoryQuestion(run: Pick<Run, "questions" | "status">) {
  return run.status === "waiting"
    ? run.questions?.find((set) => set.factoryStage)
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
      ((!allowNote && text.trim()) || attachments.length))
  )
    throw Error("Check the selected options before sending.");
  const values = choices.map((n) => item.options[n].label);

  if (text.trim()) values.push(text.trim());
  else if (attachments.length) values.push("See attached files.");

  if (!values.length) throw Error("Answer each question before sending.");

  return values;
}

export function formatAnswers(set: QuestionSet, answers: readonly Answer[]) {
  if (answers.length !== set.items.length)
    throw Error("Answer each question before sending.");
  const attachments = answers.flatMap((a) => a.attachments);
  const issue = attachmentProblem(attachments);

  if (issue) throw Error(issue);

  const values = set.items.map((item, i) =>
    answerValues(item, answers[i], !!set.factoryStage),
  );

  const prompt =
    "Answers to your questions\n\n" +
    set.items
      .map(
        (item, i) =>
          item.question +
          "\n" +
          values[i].join(", ") +
          answers[i].attachments.map((a) => "\nFile · " + a.name).join(""),
      )
      .join("\n\n");

  return { prompt, attachments, values };
}
