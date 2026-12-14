import { Action, type Run } from "../../../shared/contracts.ts";
import {
  mergePoint,
  canBranch,
  branchPoint,
  sameWorkspace,
} from "../../../shared/forks.ts";
import { type Model, Msg, send, set } from "../../app/model.ts";
import { Actions, Button, Icon, Property } from "../../components/controls.ts";
import { type H, TextInput, focus } from "../../app/ui.ts";

export function freshLabel(r: Run) {
  return r.folder || r.inPlace
    ? "New thread in this folder"
    : "New thread in this worktree";
}

export function freshButton(h: H, r: Run) {
  return (
    canBranch(r) &&
    Button(h, {
      label: freshLabel(r),
      icon: "MessageSquare",
      variant: "plain",
      onClick: Msg.Branch({ id: r.id, reply: null }),
    })
  );
}

export function branchDialog(h: H, m: Model, r: Run) {
  const { reply, expected } = m.branch;

  if (!canBranch(r) || expected !== branchPoint(r, reply))
    return h.p("The source changed. Choose the thread again.");
  const source = reply === null ? undefined : r.entries[reply];

  const action = Action.cases.BranchThread.make({
    id: r.id,
    reply,
    expected,
    title: m.title,
  });

  return h.div(
    h.h4(source ? "Fork from this reply" : freshLabel(r)),
    Property(h, "Source", r.title),
    source &&
      h.p
        .class("branch-quote")
        .children(source.text.slice(0, 320), source.text.length > 320 && "…"),
    TextInput(h, "title", "New thread title", m.title).onMount(focus({})),
    Property(h, "Shared folder", r.cwd),
    source
      ? h.p(
          "Keep the conversation through this reply and group the fork with its source. Later messages, queued work and PR watches stay with the original thread.",
        )
      : h.p(
          "Start with an empty conversation. The current thread keeps its messages and draft.",
        ),
    h.p
      .class("muted")
      .children(
        source && r.design
          ? "Both threads share the folder. The fork keeps the read-only design workflow."
          : "Both threads use the files as they are now. Edits are visible to both. The direct agent starts when you send a message.",
      ),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: source ? "Create fork" : "Create thread",
        variant: "primary",
        onClick: send(action),
        disabled:
          m.busy || !m.online || !m.title.trim() || m.title.length > 100,
      }),
    ),
  );
}

export function related(h: H, m: Model, r: Run) {
  const origin = r.origin;
  const reply = mergePoint(r);
  const parent = origin && m.data.runs.find((a) => a.id === origin.thread);

  const children = m.data.runs.filter(
    (a) => a.origin?.thread === r.id && !a.archived,
  );

  if (!origin && !children.length) return;

  function link(row: Run, role: string) {
    return h.button
      .key(row.id)
      .class("target-chip")
      .attr("title", row.title)
      .on("click", Msg.Select({ id: row.id }))
      .children(
        Icon(h, "GitBranch", 13),
        h.small(role),
        h.span.class("truncate").children(row.title),
        sameWorkspace(r, row) && h.small("Shared folder"),
      );
  }

  return h.nav
    .class("model-targets compare-nav")
    .attr("aria-label", "Related threads")
    .children(
      parent
        ? link(parent, origin?.reply === null ? "Started from" : "Forked from")
        : origin && h.small("Source unavailable · " + origin.title),
      parent &&
        reply >= 0 &&
        canBranch(parent) &&
        Button(h, {
          label: "Merge back",
          accessibleLabel: "Merge back to " + parent.title,
          icon: "GitPullRequest",
          variant: "plain",
          disabled: m.busy || !m.online,
          onClick: send(
            Action.cases.MergeBack.make({
              id: r.id,
              target: parent.id,
              reply,
              token: parent.pendingMerge?.token ?? "",
            }),
          ),
        }),
      children.map((child) =>
        link(child, child.origin?.reply === null ? "New thread" : "Fork"),
      ),
    );
}

export function pendingFindings(h: H, m: Model, r: Run) {
  const merge = r.pendingMerge;

  if (!merge) return;

  return h.div.class("demo-end apart").children(
    h.span
      .class("truncate")
      .children("Next message includes context from " + merge.title),
    Button(h, {
      label: "Review fork context",
      variant: "plain",
      icon: "GitPullRequest",
      disabled: m.busy,
      onClick: set("modal", "Fork context"),
    }),
  );
}

export function findingsDialog(h: H, m: Model, r: Run) {
  const merge = r.pendingMerge;

  if (!merge) return h.p("The fork context has already been sent or removed.");

  return h.div(
    h.strong(merge.title),
    h.p(
      "These messages from the fork will be included with your next request. No files or Git branches will be merged.",
    ),
    h.pre.class("branch-quote scroll").children(merge.text),
    Actions(h).children(
      Button(h, {
        label: "Remove context",
        disabled: m.busy || !m.online,
        onClick: send(
          Action.cases.DiscardMerge.make({ id: r.id, token: merge.token }),
        ),
      }),
      Button(h, {
        label: "Keep context",
        variant: "primary",
        onClick: Msg.Close(),
      }),
    ),
  );
}
