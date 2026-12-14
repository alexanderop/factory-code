import type { Handoff, SessionState } from "../../../shared/activity.ts";
import type { H } from "../../app/ui.ts";

const messages = {
  forked:
    "The provider created a separate session at the selected reply. Later turns remain only in the source session.",
  started:
    "The agent saved this conversation on the machine running the CLI. Compatible follow-ups can reopen it.",
  resumed:
    "The agent reopened the same conversation. Factory Code sent this request without repeating earlier messages.",
  recovered:
    "The CLI could not find the previous session. Factory Code started a new one using saved conversation history.",
};

export function sessionReceipt(h: H, state: SessionState) {
  return h.details
    .class("history-receipt")
    .children(
      h.summary("Provider session · " + state),
      h.div.children(
        h.span(messages[state]),
        h.span(
          "Use /clear to start fresh. This leaves earlier provider files on disk.",
        ),
      ),
    );
}

export function handoffReceipt(h: H, history: Handoff) {
  const { budget, bytes, omitted, clipped, total, outcomes, partial, details } =
    history;

  const limited = omitted > 0 || clipped > 0;
  const count = total - omitted;

  const label =
    "History · " +
    count +
    " of " +
    total +
    " items" +
    (clipped ? " · " + clipped + " shortened" : "");

  return h.details
    .class("history-receipt")
    .children(
      h.summary(label),
      h.div.children(
        h.strong(
          history.delivery === "messages"
            ? "Earlier turns sent as Codex messages"
            : "History included as attributed text",
        ),
        h.span(
          budget
            ? bytes.toLocaleString() +
                " of " +
                budget.toLocaleString() +
                " bytes allocated to history"
            : "The current request left no space for earlier messages.",
        ),
        limited &&
          h.span(
            "The agent could retrieve omitted content from this conversation with read_thread.",
          ),
        partial > 0 &&
          h.span(
            partial === 1
              ? "One unfinished reply was marked as incomplete."
              : partial + " replies were marked as incomplete.",
          ),
        outcomes > 0 &&
          h.span(
            details
              ? "Activity may include saved commands, output excerpts and edited paths."
              : "Activity includes outcomes and exit codes only.",
          ),
        h.span("The current request is separate from this count."),
      ),
    );
}
