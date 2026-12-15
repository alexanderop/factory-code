import type { Html } from "@effect/ui/html";
import { DesignAction, type System } from "../../../shared/design.ts";
import { designChanges, type Change } from "../../../shared/designChanges.ts";
import { Button, Icon } from "../../components/controls.ts";
import { Event, type Model } from "./state.ts";

type H = Html.H<Event>;

function finding(h: H, item: Change, project: string, checked: number) {
  const added = !item.before;
  const removed = !item.after;

  return h.div.class("ds-change").children(
    h.div
      .class("ds-row")
      .children(
        h.span
          .class("ds-badge")
          .children(added ? "Added" : removed ? "Removed" : "Changed"),
        h.strong(item.name),
        item.citation && h.small(item.kind),
      ),
    item.kind === "Preview"
      ? h.iframe.key(String(checked)).attrs({
          src: "/api/prototype/" + project + "/proposed",
          sandbox: "",
          title: "Proposed component preview",
          referrerpolicy: "no-referrer",
        })
      : h.div
          .class("ds-change-values")
          .children(
            !!item.before &&
              h.div.children(h.small("Before"), h.span(item.before)),
            !!item.after &&
              h.div.children(h.small("After"), h.span(item.after)),
          ),
    item.citation && h.code(item.citation),
  );
}

export function review(h: H, m: Model, kit: System, project: string) {
  const result = m.book.review;

  if (!result) return false;
  const changes = result.proposal ? designChanges(kit, result.proposal) : [];
  const name = result.provider === "codex" ? "Codex" : "Claude Code";

  return h.section
    .class("ds-card ds-review")
    .attr("aria-label", "Design review")
    .children(
      h.div.class("ds-between").children(
        h.div
          .class("ds-row")
          .attr("role", "status")
          .children(
            Icon(h, changes.length ? "ListChecks" : "CircleCheck"),
            h.strong(
              changes.length
                ? changes.length +
                    (changes.length === 1
                      ? " proposed change"
                      : " proposed changes")
                : "No design changes found",
            ),
          ),
        Button(h, {
          label: changes.length ? "Discard update" : "Dismiss review",
          disabled: !!m.request,
          variant: "plain",
          onClick: Event.Request({
            action: DesignAction.cases.Dismiss.make({}),
          }),
        }),
      ),
      h.small(name + " · " + new Date(result.checked).toLocaleString()),
      h.p(result.report),
      !!changes.length &&
        h.div.class("ds-stack").children(
          h.div
            .class("ds-change-list scroll")
            .children(
              changes.map((item) => finding(h, item, project, result.checked)),
            ),
          h.div.class("ds-row").children(
            Button(h, {
              label: "Apply update",
              disabled: !!m.request,
              variant: "primary",
              icon: "Check",
              onClick: Event.Request({
                action: DesignAction.cases.Apply.make({}),
              }),
            }),
            h.small("Your saved prototypes and guidance stay intact."),
          ),
        ),
    );
}
