import { useWebHost } from "@factory-code/plugin-host/web";
import * as S from "effect/Schema";
import { T, useGT } from "gt-react";

const Questions = S.Struct({
  type: S.Literal("factory.questions"),
  key: S.NonEmptyString,
  index: S.Int,
  items: S.Array(
    S.Struct({
      header: S.String,
      question: S.String,
      detail: S.optionalKey(S.String),
      multiple: S.Boolean,
      custom: S.Boolean,
      options: S.Array(
        S.Struct({
          label: S.String,
          description: S.String,
          recommended: S.optionalKey(S.Boolean),
        }),
      ),
    }),
  ),
  header: S.String,
  selected: S.Array(S.Int),
  text: S.String,
  disabled: S.Boolean,
  canAdvance: S.Boolean,
  submitLabel: S.String,
  dismissLabel: S.String,
  confirming: S.Boolean,
  notice: S.String,
});

export type Questions = typeof Questions.Type;
export const isQuestions = S.is(Questions);
export const isClosed = S.is(
  S.Struct({ type: S.Literal("factory.questions.closed"), key: S.String }),
);

export function FactoryQuestions({
  input,
  send,
}: {
  input: Questions;
  send: (message: unknown) => void;
}) {
  const { AskQuestions, Button } = useWebHost();
  const gt = useGT();
  const current = input.items[input.index];
  const edit = (
    action: "select" | "text" | "previous" | "next" | "submit" | "keep" | "dismiss",
    data?: { choice: number } | { text: string },
  ) =>
    send({
      type: "factory.answer",
      key: input.key,
      index: input.index,
      confirming: input.confirming,
      action,
      ...data,
    });
  return (
    <AskQuestions
      requestId={input.key}
      questions={input.items.map((item) => ({
        header: [input.header, item.header].filter(Boolean).join(" · "),
        question:
          item.options.length > 1
            ? item.question
            : [item.question, item.detail].filter(Boolean).join("\n\n"),
        multiSelect: item.multiple,
        allowCustomAnswer: item.custom,
        options: item.options.map((option) => ({
          label: option.label,
          description: [
            option.recommended && gt`Recommended`,
            option.description !== option.label && option.description,
          ]
            .filter(Boolean)
            .join(" · "),
        })),
      }))}
      index={input.index}
      selected={input.selected}
      text={input.text}
      disabled={input.disabled}
      canAdvance={input.canAdvance && !input.confirming}
      submitLabel={input.submitLabel}
      onSelect={(choice) => edit("select", { choice })}
      onText={(text) => edit("text", { text })}
      onPrevious={() => edit("previous")}
      onNext={() => edit("next")}
      onSubmit={() => edit("submit")}
      context={
        <>
          {current?.detail && current.options.length > 1 && (
            <details key={input.index} className="text-muted-foreground">
              <summary className="cursor-pointer">
                <T>Details</T>
              </summary>
              <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{current.detail}</p>
            </details>
          )}
          {input.notice && <p className="text-muted-foreground">{input.notice}</p>}
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        {input.confirming && (
          <Button size="sm" variant="outline" onClick={() => edit("keep")}>
            <T>Keep editing</T>
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={input.disabled} onClick={() => edit("dismiss")}>
          {input.dismissLabel}
        </Button>
      </div>
    </AskQuestions>
  );
}
