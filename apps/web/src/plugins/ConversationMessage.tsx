import type { WebHost } from "@factory-code/plugin-host/web";
import { TERMINAL_PALETTES, terminalOutputSpans } from "@t3tools/shared/terminalOutput";
import type { ComponentProps } from "react";
import ChatMarkdown from "../components/ChatMarkdown";
import { useTheme } from "../hooks/useTheme";

export default function ConversationMessage({
  text,
  format,
  streaming,
}: ComponentProps<WebHost["ConversationMessage"]>) {
  const { resolvedTheme } = useTheme();
  if (format === "terminal") {
    return (
      <pre className="max-h-80 overflow-auto rounded-md bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere">
        {terminalOutputSpans(text, TERMINAL_PALETTES[resolvedTheme]).map((span, index) =>
          span.style === null ? (
            span.text
          ) : (
            // oxlint-disable-next-line react/no-array-index-key -- terminal spans are ordered fragments of a single string.
            <span key={index} style={span.style}>
              {span.text}
            </span>
          ),
        )}
      </pre>
    );
  }
  return <ChatMarkdown text={text} cwd={undefined} isStreaming={!!streaming} className="text-sm" />;
}
