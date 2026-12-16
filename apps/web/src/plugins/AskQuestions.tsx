import type { AskQuestionsProps } from "@factory-code/plugin-host/web";
import { RuntimeRequestId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ComposerBanner } from "../components/chat/ComposerBanner";
import { ComposerPendingUserInputCard } from "../components/chat/ComposerPendingUserInputPanel";
import { ComposerPrimaryActions } from "../components/chat/ComposerPrimaryActions";
import { Textarea } from "../components/ui/textarea";

export default function AskQuestions(props: AskQuestionsProps) {
  const gt = useGT();
  const { index, disabled, canAdvance, onNext, onSubmit } = props;
  const questions = props.questions.map((question, i) => ({
    ...question,
    id: String(i),
    options: question.options.map((option, j) => ({ ...option, value: String(j) })),
  }));
  const current = questions[index];
  if (!current) return null;
  const last = index === questions.length - 1;

  return (
    <form
      className="mx-auto max-h-[60dvh] w-full max-w-3xl shrink-0 overflow-y-auto p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && canAdvance) (last ? onSubmit : onNext)();
      }}
    >
      <ComposerBanner.Root detached>
        <ComposerPendingUserInputCard
          prompt={{
            requestId: RuntimeRequestId.make(props.requestId),
            questions,
            responseCapability: "live",
            dismissible: false,
          }}
          cwd={undefined}
          disabled={disabled}
          isResponding={false}
          answers={{ [current.id]: { selectedOptionValues: props.selected.map(String) } }}
          questionIndex={index}
          onToggleOption={(_, value) => {
            const choice = Number(value);
            props.onSelect(choice);
            return !props.selected.includes(choice);
          }}
          onAdvance={() => {
            // A plugin's last answer may restart work. Require an explicit submit.
            if (!last && canAdvance && !disabled && props.selected.length > 0) onNext();
          }}
          onDismiss={() => {}}
        />
        <div className="space-y-2 px-3 py-2">
          {current.allowCustomAnswer && (
            <Textarea
              key={current.id}
              data-pending-user-input-answer=""
              rows={2}
              aria-label={gt`Type your answer`}
              placeholder={gt`Type your answer`}
              defaultValue={props.text}
              disabled={disabled}
              onChange={(event) => props.onText(event.currentTarget.value)}
            />
          )}
          {props.context}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {props.children}
            <ComposerPrimaryActions
              compact={false}
              canOperateThread={!disabled}
              pendingAction={{
                questionIndex: index,
                isLastQuestion: last,
                isResponding: disabled,
                canAdvance,
                isComplete: canAdvance,
                submitLabel: props.submitLabel,
              }}
              isRunning={false}
              canInterrupt={false}
              isSendBusy={false}
              sendDisabledReason={null}
              isEnvironmentUnavailable={false}
              isPreparingWorktree={false}
              hasSendableContent={canAdvance}
              onPreviousPendingQuestion={props.onPrevious}
              onInterrupt={() => {}}
            />
          </div>
        </div>
      </ComposerBanner.Root>
    </form>
  );
}
