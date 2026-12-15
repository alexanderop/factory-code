import type { State } from "../../../shared/contracts.ts";
import {
  acceptsNotes,
  type Answer,
  type QuestionSet,
} from "../../../shared/questions.ts";
import type { Model } from "../../app/model.ts";

export const blankAnswer: Answer = { choices: [], text: "", attachments: [] };

export const keyFor = (set: QuestionSet, index: number) =>
  "question/" + (set.draftIds?.[index] ?? set.key + "/" + index);

export function openSets(state: State) {
  return state.runs.flatMap((r) => (r.archived ? [] : (r.questions ?? [])));
}

export function questionState(m: Model, state: State) {
  if (
    !Object.keys(m.questionDrafts).length &&
    !Object.keys(m.questionPages).length
  )
    return {};
  const sets = openSets(state);
  const retained = state.runs.flatMap((r) => r.interruptedQuestions ?? []);

  const owners = new Set(
    [...sets, ...retained].flatMap((s) => s.items.map((_, i) => keyFor(s, i))),
  );

  return {
    questionDrafts: Object.fromEntries(
      Object.entries(m.questionDrafts).filter(([key]) => owners.has(key)),
    ),
    questionPages: Object.fromEntries(
      Object.entries(m.questionPages).filter(([key]) =>
        sets.some((s) => s.key === key),
      ),
    ),
  };
}

export function responses(m: Model, set: QuestionSet) {
  return set.items.map((item, i) => {
    const draft = m.questionDrafts[keyFor(set, i)] ?? blankAnswer;

    return !acceptsNotes(set) && !item.multiple && draft.choices.length
      ? { ...blankAnswer, choices: draft.choices }
      : draft;
  });
}
