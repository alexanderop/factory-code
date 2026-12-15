import type { Run } from "../../../shared/contracts.ts";
import type { QuestionItem, QuestionSet } from "../../../shared/questions.ts";
import {
  decisionKey,
  priorReply,
  approvedPlan,
  sameSubject,
  savedDecisions,
} from "../../../shared/stageDecisions.ts";
import type { Replies } from "../../ports.ts";

export function planQuestions(
  run: Run,
  items: readonly QuestionItem[],
  native: boolean,
  optional: boolean,
) {
  const saved = savedDecisions(run);
  const open = run.questions ?? [];
  const fresh: QuestionItem[] = [];
  const prior = new Map<number, Replies[number]>();
  const promote = new Set<string>();
  const seen = new Set<string>();

  const scoped = open.flatMap((set) =>
    set.items.map((item) => ({ set, item })),
  );

  const receipt: string[] = [];

  for (const [i, item] of items.entries()) {
    const key = decisionKey(item);

    if (seen.has(key))
      throw Error(
        "Duplicate question identity. Give each subject its own header and decision key.",
      );
    seen.add(key);

    const pending = scoped.find((p) => decisionKey(p.item) === key);

    if (pending) {
      if (!sameSubject(pending.item, item))
        throw Error(
          "Decision key reused for a different question. Use a distinct key.",
        );

      if (native) throw Error("This question is already open.");

      // Draft choices are indexes into the original card. Never acknowledge
      // a replacement set of answers while the user is editing that card.
      const original = pending.item;

      if (
        original.custom !== item.custom ||
        original.multiple !== item.multiple ||
        original.options.length !== item.options.length ||
        original.options.some(
          (option) =>
            !item.options.some(
              (o) =>
                o.label === option.label &&
                o.description === option.description,
            ),
        )
      )
        throw Error(
          "The available answers changed for an open question. Retry with one consistent set of choices.",
        );

      if (!optional && pending.set.stageInput === "optional") {
        promote.add(key);
        receipt.push(key + " is now required");
      } else receipt.push(key + " is already open");
      continue;
    }

    const match = priorReply(saved, item, native);

    if (match) {
      const values = [...match.choices, ...(match.text ? [match.text] : [])];
      prior.set(i, { values, files: [] });
      receipt.push(
        key +
          " already answered with " +
          JSON.stringify(values) +
          (approvedPlan(run)
            ? ". Use the approved plan for this decision."
            : ". The reply may be partial. Do not infer consent."),
      );
      continue;
    }

    fresh.push(item);
    receipt.push(
      key + (optional ? " opened as optional" : " opened as required"),
    );
  }

  // Split a partially promoted group without changing the owner of any draft.
  const questions = open.flatMap((set): QuestionSet[] => {
    const promoted = set.items.map((item) => promote.has(decisionKey(item)));

    if (!promoted.some(Boolean)) return [set];

    if (promoted.every(Boolean))
      return [{ ...set, position: run.entries.length, stageInput: "required" }];
    const draftIds = set.draftIds ?? set.items.map((_, i) => set.key + "/" + i);

    return [true, false].map((required) => ({
      ...set,
      key: crypto.randomUUID(),
      position: run.entries.length,
      stageInput: required ? "required" : "optional",
      items: set.items.filter((_, i) => promoted[i] === required),
      draftIds: draftIds.filter((_, i) => promoted[i] === required),
    }));
  });

  return {
    questions,
    fresh,
    receipt: receipt.join("\n"),
    reused: prior.size,
    promoted: promote.size > 0,
    restore(answers: Replies | null) {
      let next = 0;

      return answers && items.map((_, i) => prior.get(i) ?? answers[next++]);
    },
  };
}
