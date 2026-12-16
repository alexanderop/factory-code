import type { Run } from "./contracts.ts";
import type {
  Answer,
  QuestionItem,
  QuestionSet,
  StageDecision,
} from "./questions.ts";
import { currentTurn } from "./factoryRun.ts";

export function localStages(run: Run) {
  return (
    !!run.factory.path &&
    !run.factory.sketchcastRunner &&
    !run.paired &&
    !run.remote &&
    !run.cloud &&
    !run.design &&
    !run.evaluation &&
    run.provider !== "example"
  );
}

function normalize(text: string) {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function decisionKey(item: QuestionItem) {
  return (
    item.decisionKey ??
    JSON.stringify([normalize(item.header), normalize(item.question)])
  );
}

export function stageAnswer(set: QuestionSet, answers: readonly Answer[]) {
  return {
    invocation: set.index,
    required: set.stageInput === "required",
    decisions: set.items.map((item, i) => ({
      key: decisionKey(item),
      header: item.header,
      question: item.question,
      choices: answers[i].choices.map((n) => item.options[n].label),
      text: answers[i].text.trim(),
      files: answers[i].attachments.map((f) => f.name),
    })),
  };
}

export function savedDecisions(run: Run) {
  return currentTurn(run).flatMap((e) => e.stageAnswer?.decisions ?? []);
}

export function sameSubject(
  a: Pick<QuestionItem, "header" | "question">,
  b: QuestionItem,
) {
  return (
    normalize(a.question) === normalize(b.question) &&
    normalize(a.header) === normalize(b.header)
  );
}

// A provider can change keys or supply a generic header for a native callback.
// Reuse a compatible reply verbatim. It may still need interpretation.
export function priorReply(
  saved: readonly StageDecision[],
  item: QuestionItem,
  native: boolean,
) {
  const exact = saved.findLast((d) => d.key === decisionKey(item));

  if (exact && !sameSubject(exact, item))
    throw Error(
      "Decision key reused for a different question. Use a distinct key.",
    );

  const matches = saved.filter(
    (d) =>
      sameSubject(d, item) ||
      (native &&
        !d.header &&
        normalize(item.question).includes(normalize(item.header)) &&
        normalize(d.question) === normalize(item.question)),
  );

  const match = exact ?? (matches.length === 1 ? matches[0] : undefined);

  if (
    !match ||
    match.files.length ||
    (!match.choices.length && (!item.custom || !match.text)) ||
    (!item.multiple && match.choices.length > 1) ||
    !match.choices.every((c) => item.options.some((o) => o.label === c))
  )
    return;

  return match;
}

// Keep the original request intact. All invocations use the same ordering
// when verifying upload IDs and exposing their paths to the provider.
export function invocationFiles(run: Run) {
  return currentTurn(run).flatMap((e) =>
    e.kind === "request" || e.stageAnswer ? (e.attachments ?? []) : [],
  );
}

// A gate answer applies only to the plan shown immediately before that gate
// in this request. A question reply or an agent saying "approved" cannot bind it.
export function approvedPlan(run: Run) {
  if (!run.factory.builtIn) return;
  const turn = currentTurn(run);

  const answer = turn.findLast(
    (e) => e.kind === "answer" && e.stage === "approve",
  );

  const index = answer?.approvedReport;

  if (
    !answer ||
    index === undefined ||
    index < run.entries.length - turn.length
  )
    return;
  const plan = run.entries[index];

  if (plan?.kind === "result" && plan.stage === answer.stage)
    return { plan: plan.text, decision: answer.text };
}

export function decisionContext(run: Run) {
  const answers = currentTurn(run).filter((e) => e.stageAnswer);
  const approved = approvedPlan(run);

  return [
    answers.length &&
      "User replies for this request. Preserve the original requirements. Apply only what was explicitly answered. Free text may be partial. Never infer approval or a scope exception from a reply. Never repeat a question under different wording or a new key.",
    ...answers.map((e) => JSON.stringify(e.stageAnswer?.decisions ?? e.text)),
    approved &&
      "The user explicitly approved the following plan at the human gate. Its recommended decisions, subject to the user's approval note, resolve earlier open questions. Follow the approved scope. Do not reopen those questions. If a new conflict makes the approved plan impossible, report the blocker.",
    approved && JSON.stringify(approved),
  ]
    .filter(Boolean)
    .join("\n\n");
}
