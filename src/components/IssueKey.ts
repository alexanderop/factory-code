import type { Html } from "@effect/ui/html";
import { issueLabel, type LinkedIssue } from "../../shared/issues.ts";

export function issueKey<M>(h: Html.H<M>, item: LinkedIssue, more = 0) {
  return h.span
    .class("issue-key", item.tracker.toLowerCase())
    .attr(
      "title",
      [item.tracker, issueLabel(item), item.title, item.status]
        .filter(Boolean)
        .join(" · "),
    )
    .children(
      h.span.class("issue-mark").attr("aria-hidden", "true"),
      h.span.class("truncate").children(item.key),
      more > 0 && h.span.class("issue-count").children("+" + more),
    );
}
