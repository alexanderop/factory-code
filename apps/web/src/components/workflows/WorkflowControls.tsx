import { T, useGT, useMessages } from "gt-react";
import type { RefObject } from "react";
import { cn } from "../../lib/utils";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { textDirection } from "../../textDirection";
import { Kbd } from "../ui/kbd";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";

export function WorkflowScopeToggle({
  queue,
  switchView,
}: {
  queue: boolean;
  switchView: (view: "queue" | "all") => void;
}) {
  const gt = useGT();
  return (
    <ToggleGroup
      aria-label={gt`How to show workflows`}
      size="sm"
      value={[queue ? "queue" : "all"]}
      onValueChange={(next) => {
        if (next[0] === "queue" || next[0] === "all") switchView(next[0]);
      }}
    >
      <Toggle value="queue">
        <T context="workflow runs that wait on the user, worked through one by one">Needs you</T>
      </Toggle>
      <Toggle value="all">
        <T context="every workflow run">All runs</T>
      </Toggle>
    </ToggleGroup>
  );
}

export function WorkflowRowStatus({
  label,
  failed,
  waiting,
  updatedAt,
  nowMs,
}: {
  label: string;
  failed: boolean;
  waiting: boolean;
  updatedAt: string | null;
  nowMs: number;
}) {
  return (
    <>
      <span
        className={cn(
          "w-28 shrink-0 truncate text-xs",
          failed
            ? "text-destructive-foreground"
            : waiting
              ? "text-warning-foreground"
              : "text-muted-foreground",
        )}
      >
        {label}
      </span>
      <RowAge value={updatedAt} nowMs={nowMs} />
    </>
  );
}

export function RowAge({
  value,
  nowMs,
}: {
  readonly value: string | null;
  readonly nowMs: number;
}) {
  const m = useMessages();
  return (
    <span
      data-row-age
      className="w-16 shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums"
    >
      {value === null ? null : formatRelativeTimeLabel(value, nowMs, m)}
    </span>
  );
}

export function WorkflowDecisionFields<
  Choice extends { value: string; label?: string; description: string | null },
>({
  choices,
  title,
  armed,
  pending,
  locked,
  reason,
  reasonRef,
  onReasonFocus,
  onReason,
  onSubmit,
}: {
  choices: readonly Choice[];
  title: string;
  armed: string | null;
  pending: string | null;
  locked: boolean;
  reason: string;
  reasonRef: RefObject<HTMLTextAreaElement | null>;
  onReasonFocus?: (focused: boolean) => void;
  onReason: (value: string) => void;
  onSubmit: (choice: Choice) => void;
}) {
  const gt = useGT();
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
        {choices.map((choice, index) => {
          const isArmed = choice.value === armed;
          const isPending = choice.value === pending;
          return (
            <button
              key={choice.value}
              type="button"
              disabled={locked}
              aria-pressed={isArmed}
              onClick={() => onSubmit(choice)}
              className={cn(
                "flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-60",
                isArmed
                  ? "border-primary bg-primary/8 ring-1 ring-primary"
                  : "hover:border-foreground/25 hover:bg-accent/50",
              )}
            >
              <span className="flex w-full items-center gap-2 text-sm font-medium">
                <Kbd variant="outline">{index + 1}</Kbd>
                <span className="min-w-0 flex-1 truncate">{choice.label ?? choice.value}</span>
                {isPending ? <Spinner className="size-3.5" /> : null}
              </span>
              {choice.description === null ? null : (
                <span className="line-clamp-2 text-xs text-muted-foreground">
                  {choice.description}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <Textarea
        ref={reasonRef}
        size="sm"
        rows={2}
        className="mt-2"
        value={reason}
        dir={textDirection(reason) ?? "auto"}
        disabled={locked}
        aria-label={gt`Reason for ${{ title }}`}
        placeholder={gt`Reason (r). Goes with whichever answer you pick.`}
        onFocus={() => onReasonFocus?.(true)}
        onBlur={() => onReasonFocus?.(false)}
        onChange={(event) => onReason(event.currentTarget.value)}
      />
    </>
  );
}
