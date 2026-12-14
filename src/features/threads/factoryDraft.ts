import {
  Action,
  hasProjectFactory,
  localFactoryReady,
  type Project,
  type Run,
} from "../../../shared/contracts.ts";
import {
  fresh,
  Msg,
  projectOf,
  selected,
  send,
  type Model,
} from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";

function requestText(run: Run) {
  const last = run.entries.findLast(
    (e) => e.kind === "request" || e.newSession,
  );

  if (
    !last ||
    last.newSession ||
    last.compactRequest ||
    last.attachments?.length ||
    last.threadAccess?.length
  )
    return "";

  return last.text;
}

export function factoryDraft(m: Model): Model {
  const run = selected(m);
  const project = projectOf(m);

  if (!run || m.busy || !project?.factory || run.project !== project.id)
    return m;

  // Keep the original worktree, follow-up and any other project drafts intact.
  return {
    ...fresh(m, project.id, "", crypto.randomUUID()),
    draft: requestText(run),
  };
}

export function directFactoryNotice(h: H, m: Model, run: Run, p: Project) {
  if (
    run.remote ||
    run.paired ||
    run.design ||
    run.sideChat ||
    run.delegation ||
    run.project !== p?.id ||
    !hasProjectFactory(p)
  )
    return false;

  const factory = p.factory;
  const available = localFactoryReady(p);

  return h.div.class("direct-factory").children(
    Icon(h, available ? "Workflow" : "CircleAlert", 15),
    h.span.children(
      h.strong("Direct agent"),
      " · ",
      factory
        ? factory.name +
            (p.inherited ? " global factory" : " factory") +
            (available ? " detected" : " unavailable locally")
        : "Factory unavailable · " + p.factoryProblem,
    ),
    factory
      ? Button(h, {
          label: !available
            ? "Review factory"
            : requestText(run)
              ? "Copy request to factory draft"
              : "New factory draft",
          variant: "plain",
          disabled: m.busy,
          onClick: Msg.FactoryDraft(),
        })
      : Button(h, {
          label: "Refresh factory",
          variant: "plain",
          disabled: m.busy || !m.online,
          onClick: send(Action.cases.Refresh.make({ id: p.id })),
        }),
  );
}
