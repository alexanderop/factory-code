import { Workspace } from "../../app/definition.ts";
import { blankAnswer } from "./state.ts";

export const questionUpdates = {
  QuestionPage: Workspace.update("QuestionPage", ($, { key, index }) =>
    $.evolve({
      discardQuestions: "",
      questionPages: { ...$.model.questionPages, [key]: index },
    }),
  ),
  QuestionText: Workspace.update("QuestionText", ($, { key, text }) => {
    const drafts = $.model.questionDrafts;
    const draft = drafts[key] ?? blankAnswer;

    return $.evolve({
      discardQuestions: "",
      questionDrafts: { ...drafts, [key]: { ...draft, text } },
    });
  }),
  QuestionChoice: Workspace.update(
    "QuestionChoice",
    ($, { key, index, multiple }) => {
      const drafts = $.model.questionDrafts;
      const draft = drafts[key] ?? blankAnswer;

      const choices = draft.choices.includes(index)
        ? draft.choices.filter((n) => n !== index)
        : multiple
          ? [...draft.choices, index]
          : [index];

      return $.evolve({
        discardQuestions: "",
        questionDrafts: { ...drafts, [key]: { ...draft, choices } },
      });
    },
  ),
};
