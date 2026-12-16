import type { WebHost } from "@factory-code/plugin-host/web";
import { T } from "gt-react";
import { useRef, useState, type ComponentProps } from "react";
import ChatMarkdown from "../components/ChatMarkdown";
import { WorkflowDecisionFields } from "../components/workflows/WorkflowControls";

function focusDecision(node: HTMLElement | null) {
  node?.focus({ preventScroll: true });
}

export default function Decision(props: ComponentProps<WebHost["Decision"]>) {
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState(props.reason);
  const [armed, setArmed] = useState<string | null>(null);
  return (
    <section
      aria-label={props.title}
      ref={focusDecision}
      aria-keyshortcuts="1 2 R"
      tabIndex={-1}
      className="mx-auto max-h-[55dvh] w-full max-w-3xl shrink-0 overflow-y-auto p-3"
      onKeyDown={(event) => {
        if (
          event.target !== event.currentTarget ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.nativeEvent.isComposing ||
          props.disabled
        )
          return;
        const choice = props.choices[Number(event.key) - 1];
        if (choice) setArmed(choice.value);
        else if (event.key === "r") reasonRef.current?.focus();
        else if (event.key === "Escape" && armed) setArmed(null);
        else if (event.key === "Enter" && armed) props.onSubmit(armed, reason);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div className="space-y-2 rounded-xl border bg-card p-3 text-sm">
        {props.children}
        {props.body && (
          <details>
            <summary className="cursor-pointer text-muted-foreground">
              <T>Review stage result</T>
            </summary>
            <ChatMarkdown text={props.body} cwd={undefined} className="mt-1.5 text-sm" />
          </details>
        )}
        <h3 className="font-medium whitespace-pre-wrap wrap-anywhere">{props.title}</h3>
        <WorkflowDecisionFields
          choices={props.choices}
          title={props.title}
          pending={null}
          armed={armed}
          locked={props.disabled}
          reason={reason}
          reasonRef={reasonRef}
          onReason={(value) => {
            setReason(value);
            props.onReason(value);
          }}
          onSubmit={(choice) => props.onSubmit(choice.value, reason)}
        />
        <p className="text-xs text-muted-foreground">
          <T>Pick with a number, then confirm with Enter, or click a choice.</T>
        </p>
      </div>
    </section>
  );
}
